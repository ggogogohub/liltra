import type { ResolvedPlayer } from "./innertube";

/**
 * Invidious resolver: public Invidious instances fetch YouTube streams from their own
 * addresses, which YouTube does not bot-gate the way it gates this app's server IPs
 * (proven 30 Dec: one open instance resolved 10/10 gated tracks while the direct
 * InnerTube walk from Vercel resolved 1/10). Instances are volunteers and vanish
 * without notice, so the list is discovered, probed and ranked — never trusted blind.
 */

// The instance API 403s non-browser user agents at its front door, so every call
// (and the relay's fetch of the streams it mints) carries a plain browser UA.
export const INVIDIOUS_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/** Last-resort instance, used when the discovery list cannot be fetched at all. */
const FALLBACK_INSTANCES = ["https://yt.chocolatemoo53.com"];

const INSTANCES_URL = "https://api.invidious.io/instances.json";
const LIST_TTL_MS = 3 * 60 * 60 * 1000;
const RANK_TTL_MS = 2 * 60 * 60 * 1000;
const PROBE_VIDEO_ID = "dQw4w9WgXcQ";
const MAX_RESOLVE_INSTANCES = 3;

interface AdaptiveFormat {
  url?: string;
  type?: string;
  bitrate?: string | number;
}

interface InvidiousVideo {
  title?: string;
  author?: string;
  lengthSeconds?: number;
  liveNow?: boolean;
  hlsUrl?: string;
  adaptiveFormats?: AdaptiveFormat[];
}

let listCache: { at: number; instances: string[] } | null = null;
let rankCache: { at: number; instances: string[] } | null = null;

function envInstances(): string[] {
  const raw = process.env.INVIDIOUS_INSTANCES?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter((value) => value.startsWith("https://"));
}

/** Candidate instance base URLs: public https, API enabled, monitor says up; best uptime first. */
async function discoverInstances(): Promise<string[]> {
  const pinned = envInstances();
  if (pinned.length > 0) return pinned;
  if (listCache && Date.now() - listCache.at < LIST_TTL_MS) return listCache.instances;
  try {
    const res = await fetch(INSTANCES_URL, {
      headers: { "User-Agent": INVIDIOUS_USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`instances list HTTP ${res.status}`);
    const raw = (await res.json()) as unknown;
    const found: { uri: string; uptime: number }[] = [];
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (!Array.isArray(entry)) continue;
        const details = entry[1] as Record<string, unknown> | undefined;
        if (!details || details.type !== "https" || details.api !== true) continue;
        const uri = typeof details.uri === "string" ? details.uri.replace(/\/+$/, "") : "";
        if (!uri.startsWith("https://")) continue;
        const monitor = (details.monitor ?? {}) as Record<string, unknown>;
        if (monitor.down === true) continue;
        found.push({ uri, uptime: typeof monitor.uptime === "number" ? monitor.uptime : 0 });
      }
    }
    found.sort((a, b) => b.uptime - a.uptime);
    const instances = found.map((item) => item.uri);
    if (instances.length > 0) {
      listCache = { at: Date.now(), instances };
      return instances;
    }
    throw new Error("instances list had no API-open https instances");
  } catch (error) {
    console.warn(`[invidious] discovery failed: ${error instanceof Error ? error.message : String(error)}`);
    return listCache?.instances ?? FALLBACK_INSTANCES;
  }
}

/**
 * Fetch one API URL from an instance. Direct first; if the instance's front door
 * refuses this server's address (the proven instance 403s Vercel IPs at Cloudflare
 * while answering other networks), fall back to public relays whose egress the
 * instance does answer: r.jina.ai, then allorigins (which intermittently 522s on
 * a cold fetch and answers on retry, so it gets three attempts). Only the small
 * JSON goes via a relay — stream bytes are fetched by /api/stream straight from
 * googlevideo, never proxied.
 */
async function fetchInstanceJson(url: string, timeoutMs: number): Promise<unknown> {
  const headers = { "User-Agent": INVIDIOUS_USER_AGENT, Accept: "application/json", "Accept-Language": "en-US,en;q=0.9" };
  const tryRoute = async (route: string, timeout: number, signal?: AbortSignal): Promise<unknown> => {
    const res = await fetch(route, {
      headers,
      signal: signal ?? AbortSignal.timeout(timeout),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  };
  // Phase 1: the direct route and the fastest relay RACE — first success wins and
  // the loser is aborted. These used to run strictly sequentially, so a refused
  // direct route burned its full timeout before the relay even started.
  const controllers = [new AbortController(), new AbortController()];
  const raced = await Promise.any([
    tryRoute(url, Math.min(timeoutMs, 8000), controllers[0].signal),
    tryRoute(`https://r.jina.ai/${url}`, 12000, controllers[1].signal),
  ]).catch(() => null);
  for (const c of controllers) c.abort(); // Loser's fetch stops here either way.
  if (raced !== null) return raced;
  // Phase 2: allorigins, two attempts at a shorter timeout (it intermittently 522s
  // on a cold fetch and answers on retry). Three 25s attempts used to put a
  // 75-second floor under every server-side resolve that reached this point.
  let lastError: Error | null = null;
  for (let i = 0; i < 2; i++) {
    try {
      return await tryRoute(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`, 15000);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("request failed");
    }
  }
  throw lastError ?? new Error("request failed");
}

async function fetchVideo(instance: string, videoId: string, timeoutMs: number): Promise<InvidiousVideo> {
  const data = await fetchInstanceJson(
    `${instance}/api/v1/videos/${videoId}?fields=title,author,lengthSeconds,liveNow,hlsUrl,adaptiveFormats`,
    timeoutMs,
  );
  return data as InvidiousVideo;
}

/**
 * Start-fast audio/mp4 (AAC) format; webm/Opus is skipped even at higher bitrate —
 * iPhone Safari cannot play it. Prefers the smallest tier at or above ~100 kbps
 * (in practice the 128k stream) over a rare 256k tier that doubles time-to-first-byte.
 */
function pickMp4Audio(video: InvidiousVideo): AdaptiveFormat | null {
  const usable = (video.adaptiveFormats ?? [])
    .filter((f) => f.url && (f.type ?? "").startsWith("audio/mp4"))
    .map((f) => ({ f, br: Number(f.bitrate) || 0 }));
  if (usable.length === 0) return null;
  const atOrAbove = usable.filter((x) => x.br >= 100_000).sort((a, b) => a.br - b.br);
  if (atOrAbove.length > 0) return atOrAbove[0].f;
  return usable.sort((a, b) => b.br - a.br)[0].f;
}

function absoluteUrl(instance: string, url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${instance}${url.startsWith("/") ? "" : "/"}${url}`;
}

/**
 * Ranked instances: probe the top candidates with one test video and put the ones
 * that actually return iPhone-playable audio first, fastest first. Unprobed and
 * failed candidates keep discovery order behind them, so a probe outage never
 * empties the chain.
 */
export async function rankedInstances(): Promise<string[]> {
  if (rankCache && Date.now() - rankCache.at < RANK_TTL_MS) return rankCache.instances;
  const discovered = await discoverInstances();
  // With only one or two candidates there is nothing to rank; probing them here
  // would just pay the relay's cold-fetch cost twice per cold start.
  if (discovered.length <= 2) {
    rankCache = { at: Date.now(), instances: discovered };
    return discovered;
  }
  const probeSet = discovered.slice(0, 6);
  const probed: { uri: string; ms: number }[] = [];
  await Promise.all(
    probeSet.map(async (instance) => {
      const started = Date.now();
      try {
        const video = await fetchVideo(instance, PROBE_VIDEO_ID, 8000);
        if (pickMp4Audio(video)) probed.push({ uri: instance, ms: Date.now() - started });
      } catch {
        // Probe failure just leaves the instance unranked, not banned.
      }
    }),
  );
  probed.sort((a, b) => a.ms - b.ms);
  const ranked = [...probed.map((item) => item.uri), ...discovered.filter((uri) => !probed.some((item) => item.uri === uri))];
  rankCache = { at: Date.now(), instances: ranked };
  return ranked;
}

/** Resolve one track through Invidious; null means every candidate failed and the caller falls back. */
export async function resolveViaInvidious(videoId: string): Promise<ResolvedPlayer | null> {
  const instances = await rankedInstances();
  const failures: string[] = [];
  for (const instance of instances.slice(0, MAX_RESOLVE_INSTANCES)) {
    const host = instance.replace(/^https?:\/\//, "");
    try {
      const video = await fetchVideo(instance, videoId, 12000);
      const audio = pickMp4Audio(video);
      const hlsUrl = video.hlsUrl ? absoluteUrl(instance, video.hlsUrl) : null;
      if (!audio?.url && !hlsUrl) {
        failures.push(`${host}: no audio/mp4 format`);
        continue;
      }
      return {
        id: videoId,
        title: video.title ?? "",
        author: video.author ?? "",
        thumbnail: `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
        duration: video.lengthSeconds ?? 0,
        isLive: video.liveNow === true,
        audioUrl: audio?.url ? absoluteUrl(instance, audio.url) : null,
        hlsUrl,
        errorReason: null,
        ua: INVIDIOUS_USER_AGENT,
        source: `invidious:${host}`,
      };
    } catch (error) {
      failures.push(`${host}: ${error instanceof Error ? error.message : "request failed"}`);
    }
  }
  if (failures.length > 0) console.warn(`[invidious] ${videoId}: ${failures.join(" / ")}`);
  return null;
}
