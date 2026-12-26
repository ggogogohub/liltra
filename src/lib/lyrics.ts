import { parseLrc, splitTrack } from "./music";
import type { Lyrics } from "./types";

const LRCLIB = "https://lrclib.net/api";
const LRCLIB_UA = "YouTubeUltra/1.0 (https://github.com/ggogogohub/youtube-ultra)";
const TIMEOUT_MS = 5000;

interface LrclibItem {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
}

async function lrclib<T>(path: string, params: Record<string, string | number>): Promise<T | null> {
  const url = `${LRCLIB}/${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": LRCLIB_UA },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (error) {
    console.warn(`[lyrics] ${path} failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function score(item: LrclibItem, duration: number): number {
  let points = 0;
  if (item.syncedLyrics) points += 4;
  else if (item.plainLyrics) points += 2;
  else if (item.instrumental) points += 1;
  else return -1;
  if (duration > 0 && typeof item.duration === "number") {
    const diff = Math.abs(item.duration - duration);
    if (diff <= 3) points += 4;
    else if (diff <= 8) points += 2;
    else if (diff > 30) points -= 2;
  }
  return points;
}

function bestMatch(items: LrclibItem[], duration: number): LrclibItem | null {
  let best: LrclibItem | null = null;
  let bestScore = 0;
  for (const item of items) {
    const s = score(item, duration);
    if (s > bestScore) {
      best = item;
      bestScore = s;
    }
  }
  return best;
}

function toLyrics(item: LrclibItem | null): Lyrics {
  if (!item) return { synced: null, plain: null, source: null };
  const synced = item.syncedLyrics ? parseLrc(item.syncedLyrics) : [];
  if (synced.length > 0) return { synced, plain: null, source: "LRCLIB" };
  if (item.instrumental) return { synced: null, plain: "Instrumental track, no lyrics.", source: "LRCLIB" };
  if (item.plainLyrics && item.plainLyrics.trim()) return { synced: null, plain: item.plainLyrics.trim(), source: "LRCLIB" };
  return { synced: null, plain: null, source: null };
}

/** Looks up time-synced lyrics on LRCLIB, trying progressively looser queries. */
export async function getLyrics(title: string, author: string, duration: number): Promise<Lyrics> {
  const { track, artist } = splitTrack(title, author);
  const queries: Array<Record<string, string>> = [];
  if (track && artist) queries.push({ track_name: track, artist_name: artist });
  if (track) queries.push({ track_name: track });
  if (track && artist) queries.push({ q: `${track} ${artist}` });
  for (const query of queries) {
    const items = await lrclib<LrclibItem[]>("search", query);
    const match = Array.isArray(items) ? bestMatch(items, duration) : null;
    if (match) return toLyrics(match);
  }
  return { synced: null, plain: null, source: null };
}
