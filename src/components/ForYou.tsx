"use client";

import { useEffect, useState } from "react";

import { cleanAuthor } from "@/lib/music";
import type { Shelf as ShelfData } from "@/lib/shelves";
import type { Track } from "@/lib/types";
import { Shelf } from "./TrackCards";

const RECENT_KEY = "liltra.recent.v1";
const LIKED_KEY = "liltra.liked.v1";

function readTracks(key: string): Track[] {
  try {
    // Matches PlayerProvider: libraries saved before the rename live under the old "ultra." prefix.
    const legacy = `ultra.${key.slice("liltra.".length)}`;
    const raw = window.localStorage.getItem(key) ?? window.localStorage.getItem(legacy);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is Track => Boolean(t) && typeof t === "object" && typeof (t as Track).id === "string" && typeof (t as Track).title === "string",
    );
  } catch {
    return [];
  }
}

function seedArtists(liked: Track[], recent: Track[]): string[] {
  const seeds: string[] = [];
  // Liked artists are the strongest signal, so they seed first; recent plays follow.
  for (const track of [...liked, ...recent]) {
    const artist = cleanAuthor(typeof track.author === "string" ? track.author : "");
    if (artist.length < 2 || artist.length > 50) continue;
    if (seeds.some((s) => s.toLowerCase() === artist.toLowerCase())) continue;
    seeds.push(artist);
    if (seeds.length >= 3) break;
  }
  return seeds;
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

/** Home shelves built from what this device has played and liked; nothing leaves the device except artist names as search seeds and the ids of top tracks for similar-song lookups. */
export function ForYou() {
  const [recent, setRecent] = useState<Track[]>([]);
  const [suggested, setSuggested] = useState<ShelfData | null>(null);

  useEffect(() => {
    const played = readTracks(RECENT_KEY);
    const likedTracks = readTracks(LIKED_KEY);
    setRecent(played.slice(0, 12));
    const exclude = [...new Set([...played, ...likedTracks].map((t) => t.id))].slice(0, 80);
    const controller = new AbortController();
    const { signal } = controller;
    const fetchItems = (url: string): Promise<Track[]> =>
      fetch(url, { signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ items?: Track[] }>) : null))
        .then((body) => body?.items ?? [])
        .catch(() => []);

    const jobs: Array<Promise<Track[]>> = [];
    // Similar songs for the listener's own top tracks (liked first) — the strongest signal,
    // ahead of the broader artist searches below.
    const seedTracks: Track[] = [];
    for (const track of [...likedTracks, ...played]) {
      if (!seedTracks.some((s) => s.id === track.id)) seedTracks.push(track);
      if (seedTracks.length >= 3) break;
    }
    for (const seed of seedTracks) {
      jobs.push(fetchItems(`/api/radio?v=${encodeURIComponent(seed.id)}`));
    }
    const artists = seedArtists(likedTracks, played);
    if (artists.length > 0) {
      jobs.push(fetchItems(`/api/for-you?seeds=${encodeURIComponent(artists.join(","))}&exclude=${exclude.join(",")}`));
    }
    if (jobs.length > 0) {
      void Promise.all(jobs).then((lists) => {
        const seen = new Set<string>(exclude);
        const merged: Track[] = [];
        for (const track of interleave(lists)) {
          if (seen.has(track.id)) continue;
          seen.add(track.id);
          merged.push(track);
          if (merged.length >= 16) break;
        }
        if (merged.length > 0) setSuggested({ id: "for-you", kind: "song", title: "Made for you", items: merged });
      });
    }
    return () => controller.abort();
  }, []);

  if (recent.length === 0 && !suggested) return null;
  return (
    <>
      {recent.length > 0 ? <Shelf shelf={{ id: "jump-back-in", kind: "song", title: "Jump back in", items: recent }} /> : null}
      {suggested ? <Shelf shelf={suggested} /> : null}
    </>
  );
}
