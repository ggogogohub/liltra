import { getHomeFeed, searchVideos } from "./innertube";
import { looksLikeSong } from "./music";
import type { Track } from "./types";

export interface Shelf {
  id: string;
  title: string;
  kind: "song" | "video";
  items: Track[];
}

interface ShelfDef {
  id: string;
  title: string;
  /** Several seeds are interleaved so one lucky search cannot dominate a shelf. */
  queries: string[];
  mode: "singles" | "mix";
}

// YouTube's generic "top hits" searches are dominated by hour-long compilations, so song shelves lean on
// artist catalogue searches ("official audio" surfaces Topic-channel singles) plus weekly-new-music queries.
const MUSIC_SHELVES: ShelfDef[] = [
  { id: "hits", title: "Today's hits", queries: ["new music this week", "the weeknd official audio", "taylor swift official audio"], mode: "singles" },
  { id: "fresh", title: "Fresh drops", queries: ["new songs 2026", "billie eilish official audio", "sza official audio"], mode: "singles" },
  { id: "lofi", title: "Low light, lo-fi", queries: ["lofi hip hop mix", "lofi beats to relax", "chillhop mix"], mode: "mix" },
  { id: "throwback", title: "Throwback anthems", queries: ["coldplay official audio", "rihanna official audio", "bruno mars official audio"], mode: "singles" },
  { id: "acoustic", title: "Slow and acoustic", queries: ["ed sheeran acoustic", "lewis capaldi official audio", "acoustic covers"], mode: "singles" },
  { id: "party", title: "Party starters", queries: ["calvin harris official audio", "david guetta official audio", "avicii official audio"], mode: "singles" },
];

const COMPILATION = /compilation|playlist|non-?stop|jukebox|mega|full album|greatest hits|top \d+ (songs|hits)|best .* songs|all songs|songs collection|audio jukebox/i;
const LIVE_OR_RADIO = /radio|live|24\/7|stream|non-?stop/i;
const SINGLE_MIN = 60;
const SINGLE_MAX = 8 * 60;
const MIX_MIN = 10 * 60;
const MIX_MAX = 6 * 3600;

function durationSeconds(text: string): number {
  const parts = text.split(":").map((p) => Number(p));
  if (text.trim() === "" || parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function fitsShelf(track: Track, mode: ShelfDef["mode"]): boolean {
  const seconds = durationSeconds(track.durationText);
  if (seconds <= 0) return false; // live streams and premieres have no length
  if (LIVE_OR_RADIO.test(track.title) || COMPILATION.test(track.title)) return false;
  if (mode === "mix") return seconds >= MIX_MIN && seconds <= MIX_MAX;
  return looksLikeSong(track.title, track.author) && seconds >= SINGLE_MIN && seconds <= SINGLE_MAX;
}

function interleave(lists: Track[][]): Track[] {
  const merged: Track[] = [];
  const seen = new Set<string>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i += 1) {
    for (const list of lists) {
      const track = list[i];
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        merged.push(track);
      }
    }
  }
  return merged;
}

async function loadMusicShelf(def: ShelfDef): Promise<Shelf> {
  const settled = await Promise.allSettled(def.queries.map((query) => searchVideos(query, 30)));
  const lists: Track[][] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") lists.push(result.value);
    else console.warn(`[shelves] ${def.id} query failed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
  }
  const merged = interleave(lists);
  const picks = merged.filter((t) => fitsShelf(t, def.mode));
  const pool = picks.length >= 6 ? picks : merged.filter((t) => durationSeconds(t.durationText) > 0);
  return { id: def.id, title: def.title, kind: "song", items: pool.slice(0, 16) };
}

/** Music-first shelves plus the live YouTube trending feed; failed shelves are dropped, not fatal. */
export async function getShelves(): Promise<Shelf[]> {
  const jobs: Array<Promise<Shelf>> = [
    getHomeFeed().then((items) => ({ id: "trending", title: "Trending on YouTube", kind: "video" as const, items })),
    ...MUSIC_SHELVES.map(loadMusicShelf),
  ];
  const settled = await Promise.allSettled(jobs);
  const shelves: Shelf[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      if (result.value.items.length > 0) shelves.push(result.value);
    } else {
      console.warn(`[shelves] dropped: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    }
  }
  return shelves;
}
