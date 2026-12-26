import { parseLrc, splitTrack } from "./music";
import type { Lyrics } from "./types";

const TIMEOUT_MS = 5000;

// MARK: NetEase Cloud Music (primary: large catalogue, time-synced LRC)

interface NeteaseArtist {
  name?: string;
}

interface NeteaseSong {
  id?: number;
  name?: string;
  artists?: NeteaseArtist[];
  duration?: number;
}

interface NeteaseLyric {
  lrc?: { lyric?: string };
  nolyric?: boolean;
  uncollected?: boolean;
}

const NETEASE_HEADERS = {
  Accept: "application/json",
  Referer: "https://music.163.com/",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u00c0-\u024f\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): string[] {
  return normalize(text).split(" ").filter((part) => part.length > 0);
}

/** Counts query words that appear in the candidate, in either direction (handles "feat." and CJK titles). */
function overlap(query: string[], candidate: string): number {
  if (query.length === 0) return 0;
  const hay = ` ${normalize(candidate)} `;
  let hits = 0;
  for (const word of query) {
    if (hay.includes(` ${word} `) || (word.length >= 3 && normalize(candidate).includes(word))) hits += 1;
  }
  return hits / query.length;
}

function scoreSong(song: NeteaseSong, track: string, artist: string, duration: number): number {
  const name = song.name ?? "";
  const artists = (song.artists ?? []).map((a) => a.name ?? "").join(" ");
  const titleTokens = tokens(track);
  const artistTokens = tokens(artist);
  const titleHit = overlap(titleTokens, name);
  const artistHit = artist ? overlap(artistTokens, artists) : 0.5;
  if (titleHit < 0.5) return -1;
  let points = Math.round(titleHit * 6) + Math.round(artistHit * 4);
  if (normalize(name) === normalize(track)) points += 2;
  const seconds = typeof song.duration === "number" ? song.duration / 1000 : 0;
  if (duration > 0 && seconds > 0) {
    const diff = Math.abs(seconds - duration);
    if (diff <= 3) points += 4;
    else if (diff <= 8) points += 2;
    else if (diff > 25) points -= 3;
  }
  return points;
}

async function neteaseJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: NETEASE_HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (error) {
    console.warn(`[lyrics] netease failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function toNeteaseLyrics(lrc: string | undefined, song: NeteaseSong): Lyrics | null {
  const synced = lrc ? parseLrc(lrc) : [];
  if (synced.length > 0) return { synced, plain: null, source: "NetEase" };
  const text = (lrc ?? "").trim();
  if (text && !/^\[[a-z]+:.*\]$/i.test(text.split(/\r?\n/)[0] ?? "")) {
    return { synced: null, plain: `${song.name ?? ""}\n\n${text}`, source: "NetEase" };
  }
  return null;
}

async function fromNetease(track: string, artist: string, duration: number): Promise<Lyrics | null> {
  const queries = [`${track} ${artist}`.trim(), track].filter((q, i, all) => q && all.indexOf(q) === i);
  for (const query of queries) {
    const search = await neteaseJson<{ result?: { songs?: NeteaseSong[]; songCount?: number } }>(
      `https://music.163.com/api/search/get?${new URLSearchParams({ s: query, type: "1", limit: "10", offset: "0" })}`,
    );
    const songs = search?.result?.songs ?? [];
    const ranked = songs
      .map((song) => ({ song, points: scoreSong(song, track, artist, duration) }))
      .filter((item) => item.points >= 4 && typeof item.song.id === "number")
      .sort((a, b) => b.points - a.points)
      .slice(0, 3);
    for (const { song } of ranked) {
      const data = await neteaseJson<NeteaseLyric>(
        `https://music.163.com/api/song/lyric?id=${song.id}&lv=1&kv=1&tv=-1`,
      );
      if (!data || data.nolyric || data.uncollected) continue;
      const lyrics = toNeteaseLyrics(data.lrc?.lyric, song);
      if (lyrics) return lyrics;
    }
  }
  return null;
}

// MARK: LRCLIB (fallback)

const LRCLIB = "https://lrclib.net/api";
const LRCLIB_UA = "Liltra/1.0 (https://github.com/ggogogohub/liltra)";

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

function scoreLrclib(item: LrclibItem, duration: number): number {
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

function bestLrclib(items: LrclibItem[], duration: number): LrclibItem | null {
  let best: LrclibItem | null = null;
  let bestScore = 0;
  for (const item of items) {
    const s = scoreLrclib(item, duration);
    if (s > bestScore) {
      best = item;
      bestScore = s;
    }
  }
  return best;
}

function toLrclibLyrics(item: LrclibItem | null): Lyrics | null {
  if (!item) return null;
  const synced = item.syncedLyrics ? parseLrc(item.syncedLyrics) : [];
  if (synced.length > 0) return { synced, plain: null, source: "LRCLIB" };
  if (item.instrumental) return { synced: null, plain: "Instrumental track, no lyrics.", source: "LRCLIB" };
  if (item.plainLyrics && item.plainLyrics.trim()) return { synced: null, plain: item.plainLyrics.trim(), source: "LRCLIB" };
  return null;
}

async function fromLrclib(track: string, artist: string, duration: number): Promise<Lyrics | null> {
  const queries: Array<Record<string, string>> = [];
  if (track && artist) queries.push({ track_name: track, artist_name: artist });
  if (track) queries.push({ track_name: track });
  if (track && artist) queries.push({ q: `${track} ${artist}` });
  for (const query of queries) {
    const items = await lrclib<LrclibItem[]>("search", query);
    const lyrics = toLrclibLyrics(bestLrclib(Array.isArray(items) ? items : [], duration));
    if (lyrics) return lyrics;
  }
  return null;
}

// MARK: lyrics.ovh (last-resort plain text)

async function fromLyricsOvh(track: string, artist: string): Promise<Lyrics | null> {
  if (!track || !artist) return null;
  try {
    const res = await fetch(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(track)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { lyrics?: string };
    const text = (body.lyrics ?? "").replace(/\r\n/g, "\n").trim();
    if (!text) return null;
    return { synced: null, plain: text, source: "Lyrics.ovh" };
  } catch {
    return null;
  }
}

const EMPTY: Lyrics = { synced: null, plain: null, source: null };

/** Finds time-synced lyrics: NetEase first, then LRCLIB, then plain-text lyrics.ovh. */
export async function getLyrics(title: string, author: string, duration: number): Promise<Lyrics> {
  const { track, artist } = splitTrack(title, author);
  if (!track) return EMPTY;
  const netease = await fromNetease(track, artist, duration);
  if (netease) return netease;
  const lrclibResult = await fromLrclib(track, artist, duration);
  if (lrclibResult) return lrclibResult;
  const ovh = await fromLyricsOvh(track, artist);
  if (ovh) return ovh;
  return EMPTY;
}
