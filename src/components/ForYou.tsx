"use client";

import { useEffect, useState } from "react";

import { cleanAuthor } from "@/lib/music";
import type { Shelf as ShelfData } from "@/lib/shelves";
import type { Track } from "@/lib/types";
import { Shelf } from "./TrackCards";

const RECENT_KEY = "liltra.recent.v1";
const LIKED_KEY = "liltra.liked.v1";
const ROT_KEY = "liltra.foryou.rot.v1";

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
  const [because, setBecause] = useState<ShelfData[]>([]);

  useEffect(() => {
    const played = readTracks(RECENT_KEY);
    const likedTracks = readTracks(LIKED_KEY);
    setRecent(played.slice(0, 12));
    const exclude = [...new Set([...played, ...likedTracks].map((t) => t.id))].slice(0, 80);
    const excludeSet = new Set(exclude);
    const controller = new AbortController();
    const { signal } = controller;
    // no-store on purpose: these shelves must be rebuilt from today's listening on every visit,
    // never served from a browser cache of an earlier visit.
    const fetchItems = (url: string): Promise<Track[]> =>
      fetch(url, { signal, cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ items?: Track[] }>) : null))
        .then((body) => body?.items ?? [])
        .catch(() => []);

    // Seed pool: liked first (strongest signal), then recent plays. The starting point rotates
    // on every visit, so the home opens on different corners of the listener's taste each time
    // instead of the same three tracks forever — and new listening reshapes the pool at once.
    const pool: Track[] = [];
    for (const track of [...likedTracks, ...played]) {
      if (!pool.some((s) => s.id === track.id)) pool.push(track);
    }
    let rot = 0;
    try {
      rot = Number(window.localStorage.getItem(ROT_KEY) ?? "0") || 0;
      window.localStorage.setItem(ROT_KEY, String(rot + 1));
    } catch {
      rot = 0;
    }
    const rotated = pool.map((_, i) => pool[(i + rot) % pool.length]);
    const seedTracks = rotated.slice(0, 3);

    const radioJobs = seedTracks.map((seed) => fetchItems(`/api/radio?v=${encodeURIComponent(seed.id)}`));
    const artists = seedArtists(likedTracks, played);
    const jobs: Array<Promise<Track[]>> = [...radioJobs];
    if (artists.length > 0) {
      jobs.push(fetchItems(`/api/for-you?seeds=${encodeURIComponent(artists.join(","))}&exclude=${exclude.join(",")}`));
    }
    if (jobs.length > 0) {
      void Promise.all(jobs).then((lists) => {
        const radioLists = lists.slice(0, radioJobs.length);
        // One shelf per seed track: "More like <artist>", straight from that track's similars.
        const shelves: ShelfData[] = [];
        seedTracks.forEach((seed, i) => {
          const items = (radioLists[i] ?? []).filter((t) => !excludeSet.has(t.id)).slice(0, 12);
          if (items.length < 4) return;
          const artist = cleanAuthor(typeof seed.author === "string" ? seed.author : "");
          shelves.push({
            id: `because-${seed.id}`,
            kind: "song",
            title: artist.length >= 2 ? `More like ${artist}` : "More like this",
            items,
          });
        });
        setBecause(shelves.slice(0, 2));
        // And one merged mix across every source, for the top of the personalised block.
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

  if (recent.length === 0 && !suggested && because.length === 0) return null;
  return (
    <>
      {recent.length > 0 ? <Shelf shelf={{ id: "jump-back-in", kind: "song", title: "Jump back in", items: recent }} /> : null}
      {suggested ? <Shelf shelf={suggested} /> : null}
      {because.map((shelf) => (
        <Shelf key={shelf.id} shelf={shelf} />
      ))}
    </>
  );
}
