import { runCacheEpochPurge } from "./cache-epoch";
import type { PlayerResponse } from "./types";

// Force-clear BEFORE anything in this module can read the stored caches:
// entries from older builds (dead stream URLs, retired instances) must never
// be trusted by this build. Runs once, at module load; user data is untouched
// (see cache-epoch.ts for exactly what is and isn't cleared).
runCacheEpochPurge();

/**
 * Client-side Invidious resolve — the twist (30 Dec).
 *
 * Every server-side gate in this app's history is about the CALLER's address:
 * YouTube bot-gates the server IPs, and the one open Invidious instance's front
 * door 403s those same IPs while answering residential/mobile networks fine
 * (proven: 10/10 from non-datacenter networks, CORS header is
 * "Access-Control-Allow-Origin: *", and the instance 403s non-browser user
 * agents — a real browser sends a real one). So the phone asks the instance
 * itself. The returned googlevideo URL needs no CORS to PLAY — a media element
 * is not fetch — only this small JSON lookup needed CORS, and it has it.
 *
 * Any failure here returns null and the caller falls through to the server
 * chain (/api/player) exactly as before. Nothing user-visible may break
 * because the client attempt failed.
 *
 * Latency rules (30 Dec, after Sonu's "ages to play" report):
 * - Resolved tracks are cached (memory + localStorage) until the stream URL
 *   itself is about to expire, so a replay makes ZERO network calls.
 * - The instance list is cached the same way and warmed on app start, so a
 *   tap never pays the list fetch.
 * - In-flight resolves are deduped, so prefetching the up-next track and then
 *   tapping Next share one request.
 * - The audio format picked is the ~128 kbps AAC tier: it starts as fast as
 *   the 48k tier audibly matters and sounds clearly better; the rare 256k
 *   tier only doubles the bytes before first sound.
 */

const FALLBACK_INSTANCES = ["https://yt.chocolatemoo53.com"];
const INSTANCE_TIMEOUT_MS = 4000;
const MAX_INSTANCES = 2;

const INSTANCES_KEY = "liltra.instances.v1";
const RESOLVE_KEY = "liltra.resolve.v1";
const INSTANCES_TTL_MS = 6 * 60 * 60 * 1000;
const RESOLVE_FALLBACK_TTL_MS = 30 * 60 * 1000;
const MAX_RESOLVE_ENTRIES = 60;

// MARK: instance list cache

interface InstancesEntry {
  at: number;
  instances: string[];
}

let instancesMem: InstancesEntry | null = null;
let instancesRefresh: Promise<string[]> | null = null;

function readInstancesDisk(): InstancesEntry | null {
  try {
    const raw = window.localStorage.getItem(INSTANCES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as InstancesEntry;
    if (!parsed || typeof parsed.at !== "number" || !Array.isArray(parsed.instances)) return null;
    const instances = parsed.instances.filter((v): v is string => typeof v === "string" && v.startsWith("https://"));
    return instances.length > 0 ? { at: parsed.at, instances } : null;
  } catch {
    return null;
  }
}

function writeInstancesDisk(entry: InstancesEntry): void {
  try {
    window.localStorage.setItem(INSTANCES_KEY, JSON.stringify(entry));
  } catch {
    // Private mode / quota: the in-memory copy still serves this session.
  }
}

async function refreshInstances(): Promise<string[]> {
  if (instancesRefresh) return instancesRefresh;
  instancesRefresh = (async () => {
    try {
      const res = await fetch("/api/invidious-instances", { signal: AbortSignal.timeout(2500) });
      if (!res.ok) throw new Error(`instances HTTP ${res.status}`);
      const body = (await res.json()) as { instances?: unknown };
      const list = Array.isArray(body.instances)
        ? body.instances.filter((value): value is string => typeof value === "string" && value.startsWith("https://"))
        : [];
      const instances = list.length > 0 ? list : FALLBACK_INSTANCES;
      instancesMem = { at: Date.now(), instances };
      writeInstancesDisk(instancesMem);
      return instances;
    } catch {
      return instancesMem?.instances ?? readInstancesDisk()?.instances ?? FALLBACK_INSTANCES;
    } finally {
      instancesRefresh = null;
    }
  })();
  return instancesRefresh;
}

async function candidateInstances(): Promise<string[]> {
  if (!instancesMem) instancesMem = readInstancesDisk();
  if (instancesMem) {
    // Stale-while-revalidate: a tap never waits on the list, even an old one —
    // the fallback instance is in every list this app has ever shipped.
    if (Date.now() - instancesMem.at >= INSTANCES_TTL_MS) void refreshInstances();
    return instancesMem.instances;
  }
  return refreshInstances();
}

/** Warm the instance list before any tap needs it (app mount / first touch). */
export function warmClientInvidious(): void {
  void candidateInstances().catch(() => {
    // Warming is best-effort; a tap retries through the normal path.
  });
}

// MARK: resolve cache

interface ResolveEntry {
  at: number;
  exp: number;
  data: PlayerResponse;
}

const resolveMem = new Map<string, ResolveEntry>();
const resolveInflight = new Map<string, { at: number; promise: Promise<PlayerResponse | null> }>();
/**
 * An in-flight resolve older than this is treated as abandoned: a prefetch
 * attempt started long ago (possibly on a dying connection) must never be
 * the thing a tap waits on — the tap starts a FRESH attempt at top priority
 * instead of consuming the stale one. Failures are never cached either way:
 * resolveUncached's null is stored nowhere, and the in-flight entry is
 * deleted the moment its promise settles.
 */
const STALE_INFLIGHT_MS = INSTANCE_TIMEOUT_MS * MAX_INSTANCES + 2000;

/** googlevideo URLs carry their own expiry; stop trusting the cache shortly before it. */
function expiryFor(url: string): number {
  try {
    const raw = Number(new URL(url).searchParams.get("expire"));
    if (Number.isFinite(raw) && raw > 0) return raw * 1000 - 10 * 60 * 1000;
  } catch {
    // Not a parseable URL: fall through to the plain TTL.
  }
  return Date.now() + RESOLVE_FALLBACK_TTL_MS;
}

function readResolveDisk(): Record<string, ResolveEntry> {
  try {
    const raw = window.localStorage.getItem(RESOLVE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ResolveEntry>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getCachedResolve(videoId: string): PlayerResponse | null {
  const now = Date.now();
  const mem = resolveMem.get(videoId);
  if (mem) {
    if (mem.exp > now) return mem.data;
    resolveMem.delete(videoId);
  }
  const disk = readResolveDisk()[videoId];
  if (disk && typeof disk.exp === "number" && disk.exp > now && disk.data?.audio?.url) {
    resolveMem.set(videoId, disk);
    return disk.data;
  }
  return null;
}

function setCachedResolve(videoId: string, data: PlayerResponse): void {
  if (!data.audio?.url) return;
  const entry: ResolveEntry = { at: Date.now(), exp: expiryFor(data.audio.url), data };
  resolveMem.set(videoId, entry);
  try {
    const disk = readResolveDisk();
    disk[videoId] = entry;
    const keys = Object.keys(disk);
    if (keys.length > MAX_RESOLVE_ENTRIES) {
      keys
        .sort((a, b) => (disk[a]?.at ?? 0) - (disk[b]?.at ?? 0))
        .slice(0, keys.length - MAX_RESOLVE_ENTRIES)
        .forEach((key) => delete disk[key]);
    }
    window.localStorage.setItem(RESOLVE_KEY, JSON.stringify(disk));
  } catch {
    // Cache is an optimisation only; playback never depends on it.
  }
}

// MARK: the resolve itself

interface ClientAdaptiveFormat {
  url?: string;
  type?: string;
  bitrate?: string | number;
}

interface ClientInvidiousVideo {
  title?: string;
  author?: string;
  lengthSeconds?: number;
  liveNow?: boolean;
  adaptiveFormats?: ClientAdaptiveFormat[];
}

function absoluteUrl(instance: string, url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${instance}${url.startsWith("/") ? "" : "/"}${url}`;
}

/**
 * Start-fast audio/mp4 pick: the smallest tier at or above ~100 kbps (in
 * practice the 128k AAC stream), else the best below it. The 256k tier some
 * tracks carry doubles the bytes before first sound for no audible gain on a
 * phone speaker; the 48k tier starts marginally sooner and sounds clearly worse.
 */
function pickStartFormat(formats: ClientAdaptiveFormat[]): ClientAdaptiveFormat | null {
  const usable = formats
    .filter((f) => f.url && (f.type ?? "").startsWith("audio/mp4"))
    .map((f) => ({ f, br: Number(f.bitrate) || 0 }));
  if (usable.length === 0) return null;
  const atOrAbove = usable.filter((x) => x.br >= 100_000).sort((a, b) => a.br - b.br);
  if (atOrAbove.length > 0) return atOrAbove[0].f;
  return usable.sort((a, b) => b.br - a.br)[0].f;
}

async function resolveUncached(videoId: string): Promise<PlayerResponse | null> {
  const instances = await candidateInstances();
  for (const instance of instances.slice(0, MAX_INSTANCES)) {
    const host = instance.replace(/^https?:\/\//, "");
    try {
      const res = await fetch(
        `${instance}/api/v1/videos/${videoId}?fields=title,author,lengthSeconds,liveNow,adaptiveFormats`,
        { signal: AbortSignal.timeout(INSTANCE_TIMEOUT_MS), cache: "no-store" },
      );
      if (!res.ok) continue;
      const video = (await res.json()) as ClientInvidiousVideo;
      // Live streams stay on the server chain (HLS), this route is for audio tracks.
      if (video.liveNow) return null;
      const best = pickStartFormat(video.adaptiveFormats ?? []);
      if (!best?.url) continue;
      console.info(`[resolve] ${videoId}: client-invidious:${host}`);
      return {
        id: videoId,
        title: video.title ?? "",
        author: video.author ?? "",
        thumbnail: `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
        duration: video.lengthSeconds ?? 0,
        isLive: false,
        audio: { url: absoluteUrl(instance, best.url) },
        hls: null,
        lyrics: { synced: null, plain: null, source: null },
      };
    } catch {
      // Timeout, CORS, network — this candidate is simply out; the chain decides.
      continue;
    }
  }
  return null;
}

/**
 * Resolve one track from the browser via Invidious; null = try the next route.
 * Cached and in-flight results are shared, so a replay or a prefetched Next
 * costs zero network calls. `{ fresh: true }` bypasses the cache (stream
 * recovery after the cached URL died).
 */
export async function resolveClientInvidious(videoId: string, opts?: { fresh?: boolean }): Promise<PlayerResponse | null> {
  if (!opts?.fresh) {
    const cached = getCachedResolve(videoId);
    if (cached) {
      console.info(`[resolve] ${videoId}: client-cache`);
      return cached;
    }
    const existing = resolveInflight.get(videoId);
    if (existing && Date.now() - existing.at < STALE_INFLIGHT_MS) return existing.promise;
  }
  const promise = resolveUncached(videoId)
    .then((data) => {
      if (data) setCachedResolve(videoId, data);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      if (resolveInflight.get(videoId)?.promise === promise) resolveInflight.delete(videoId);
    });
  resolveInflight.set(videoId, { at: Date.now(), promise });
  return promise;
}

/**
 * Evict one track's cached resolve everywhere (memory + disk). Called the
 * moment a cached stream URL errors on playback: a dead entry must never be
 * handed out again — the next attempt re-resolves fresh instead of looping
 * on the same dead URL tap after tap.
 */
export function evictCachedResolve(videoId: string): void {
  resolveMem.delete(videoId);
  try {
    const disk = readResolveDisk();
    if (videoId in disk) {
      delete disk[videoId];
      window.localStorage.setItem(RESOLVE_KEY, JSON.stringify(disk));
    }
  } catch {
    // In-memory eviction already happened; disk is best-effort.
  }
}

/** Fire-and-forget resolve so an upcoming track is already cached when tapped. */
export function prefetchClientInvidious(videoId: string): void {
  void resolveClientInvidious(videoId).catch(() => {
    // Prefetch failure is invisible; the tap runs the normal chain.
  });
}

/**
 * Synchronous cache read for the tap path: a hit lets loadTrack set src and
 * call play() in the tap's own task, with no await and no network in between.
 */
export function getCachedClientResolve(videoId: string): PlayerResponse | null {
  return getCachedResolve(videoId);
}

// MARK: byte warming

/**
 * Byte warming: a detached media element loads the head of a resolved stream
 * through the SAME media loader the real player uses, so the first bytes sit
 * in the browser HTTP cache when the tap comes. fetch() cannot do this job —
 * googlevideo sends no CORS header on stream responses, so page fetch is
 * refused; a media element needs no CORS to load. (iOS may defer preload on
 * detached elements until a gesture; there this is a harmless no-op and the
 * resolve cache alone still makes the tap network-free on the resolve side.)
 *
 * Bounded hard: at most 2 warmers alive, 12 streams warmed per session, and
 * each warmer is released as soon as it can play (head fetched) — warming
 * must never compete with audible playback, so startAudio stops them all.
 */
const MAX_WARMERS = 2;
const MAX_WARMED = 12;
const warmedUrls = new Set<string>();
const liveWarmers = new Map<HTMLAudioElement, () => void>();

export function warmStream(url: string): void {
  if (typeof document === "undefined") return;
  if (!url.startsWith("https://")) return;
  if (warmedUrls.has(url) || warmedUrls.size >= MAX_WARMED) return;
  if (liveWarmers.size >= MAX_WARMERS) return;
  warmedUrls.add(url);
  const el = document.createElement("audio");
  el.preload = "auto";
  el.muted = true;
  const release = () => {
    if (!liveWarmers.delete(el)) return;
    el.removeAttribute("src");
    try {
      el.load();
    } catch {
      // Element already detached; nothing to release.
    }
  };
  liveWarmers.set(el, release);
  el.addEventListener("canplay", () => window.setTimeout(release, 1500), { once: true });
  el.addEventListener("error", release, { once: true });
  window.setTimeout(release, 20000);
  el.src = url;
  try {
    el.load();
  } catch {
    release();
  }
}

/** Real playback is starting: warmers must not compete with it for bandwidth. */
export function stopStreamWarmers(): void {
  for (const release of [...liveWarmers.values()]) release();
}
