import { NextResponse } from "next/server";

import { searchVideos } from "@/lib/innertube";
import { looksLikeSong } from "@/lib/music";
import type { Track } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SEEDS = 3;
const MAX_EXCLUDE = 80;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const COMPILATION = /compilation|playlist|non-?stop|jukebox|mega|full album|greatest hits|top \d+ (songs|hits)|best .* songs|all songs|songs collection|audio jukebox|radio|live|24\/7/i;

function durationSeconds(text: string): number {
  const parts = text.split(":").map(Number);
  if (!text.trim() || parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function fits(track: Track): boolean {
  const seconds = durationSeconds(track.durationText);
  return seconds >= 60 && seconds <= 8 * 60 && looksLikeSong(track.title, track.author) && !COMPILATION.test(track.title);
}

// Seeds are artist names picked on the device from listening history; they only ever become a YouTube search query.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const seeds = (params.get("seeds") ?? "")
    // eslint-disable-next-line no-control-regex
    .split(",")
    .map((s) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, MAX_SEEDS);
  if (seeds.length === 0) {
    return NextResponse.json({ error: "Missing seeds." }, { status: 400 });
  }
  const exclude = new Set((params.get("exclude") ?? "").split(",").filter((id) => VIDEO_ID.test(id)).slice(0, MAX_EXCLUDE));

  const settled = await Promise.allSettled(seeds.map((seed) => searchVideos(`${seed} official audio`, 24)));
  const lists: Track[][] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") lists.push(result.value);
    else console.warn(`[for-you] search failed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
  }

  const items: Track[] = [];
  const seen = new Set<string>(exclude);
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest && items.length < 16; i += 1) {
    for (const list of lists) {
      const track = list[i];
      if (!track || seen.has(track.id) || !fits(track)) continue;
      seen.add(track.id);
      items.push(track);
      if (items.length >= 16) break;
    }
  }
  if (items.length === 0) {
    return NextResponse.json({ items: [] }, { headers: { "Cache-Control": "private, max-age=300" } });
  }
  return NextResponse.json({ items }, { headers: { "Cache-Control": "private, max-age=900" } });
}
