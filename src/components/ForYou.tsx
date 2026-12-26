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

function seedArtists(recent: Track[], liked: Track[]): string[] {
  const seeds: string[] = [];
  for (const track of [...recent, ...liked]) {
    const artist = cleanAuthor(typeof track.author === "string" ? track.author : "");
    if (artist.length < 2 || artist.length > 50) continue;
    if (seeds.some((s) => s.toLowerCase() === artist.toLowerCase())) continue;
    seeds.push(artist);
    if (seeds.length >= 3) break;
  }
  return seeds;
}

/** Home shelves built from what this device has played and liked; nothing leaves the device except artist names as search seeds. */
export function ForYou() {
  const [recent, setRecent] = useState<Track[]>([]);
  const [suggested, setSuggested] = useState<ShelfData | null>(null);

  useEffect(() => {
    const played = readTracks(RECENT_KEY);
    const liked = readTracks(LIKED_KEY);
    setRecent(played.slice(0, 12));
    const seeds = seedArtists(played, liked);
    if (seeds.length === 0) return;
    const exclude = [...new Set([...played, ...liked].map((t) => t.id))].slice(0, 80);
    const controller = new AbortController();
    fetch(`/api/for-you?seeds=${encodeURIComponent(seeds.join(","))}&exclude=${exclude.join(",")}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: Track[] }>) : null))
      .then((body) => {
        if (body?.items?.length) setSuggested({ id: "for-you", kind: "song", title: "Made for you", items: body.items });
      })
      .catch(() => {
        // Suggestions are optional; the rest of home still works without history-driven shelves.
      });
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
