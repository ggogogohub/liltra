import type { PlayerResponse } from "./types";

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
 */

const FALLBACK_INSTANCES = ["https://yt.chocolatemoo53.com"];
const INSTANCE_TIMEOUT_MS = 4000;
const MAX_INSTANCES = 3;

let instancesCache: { at: number; instances: string[] } | null = null;

async function candidateInstances(): Promise<string[]> {
  if (instancesCache && Date.now() - instancesCache.at < 10 * 60 * 1000) return instancesCache.instances;
  try {
    const res = await fetch("/api/invidious-instances", { signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error(`instances HTTP ${res.status}`);
    const body = (await res.json()) as { instances?: unknown };
    const list = Array.isArray(body.instances)
      ? body.instances.filter((value): value is string => typeof value === "string" && value.startsWith("https://"))
      : [];
    const instances = list.length > 0 ? list : FALLBACK_INSTANCES;
    instancesCache = { at: Date.now(), instances };
    return instances;
  } catch {
    return instancesCache?.instances ?? FALLBACK_INSTANCES;
  }
}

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

/** Resolve one track from the browser via Invidious; null = try the next route. */
export async function resolveClientInvidious(videoId: string): Promise<PlayerResponse | null> {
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
      // audio/mp4 (AAC) only, best bitrate — webm/Opus is unplayable in iPhone Safari.
      let best: ClientAdaptiveFormat | null = null;
      let bestBitrate = -1;
      for (const format of video.adaptiveFormats ?? []) {
        if (!format.url) continue;
        if (!(format.type ?? "").startsWith("audio/mp4")) continue;
        const bitrate = Number(format.bitrate) || 0;
        if (!best || bitrate > bestBitrate) {
          best = format;
          bestBitrate = bitrate;
        }
      }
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
