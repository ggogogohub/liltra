import { NextResponse } from "next/server";

import { getRelated } from "@/lib/innertube";
import { looksLikeSong } from "@/lib/music";
import type { Track } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

/**
 * Similar songs for one track, from YouTube's watch-next list. The player appends these when the
 * queue runs out (autoplay), and the home shelf mixes them from the listener's own top tracks.
 * Song-shaped results are preferred; if a video's neighbours are mostly long-form, the raw list
 * still returns so playback can continue rather than stop.
 */
export async function GET(request: Request) {
  const videoId = new URL(request.url).searchParams.get("v") ?? "";
  if (!VIDEO_ID.test(videoId)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }
  try {
    const related = await getRelated(videoId);
    const songs = related.filter(fits);
    const items = (songs.length >= 4 ? songs : related).slice(0, 16);
    return NextResponse.json({ items }, { headers: { "Cache-Control": "private, max-age=900" } });
  } catch (error) {
    console.warn(`[radio] ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
    return NextResponse.json({ error: "Similar songs are unavailable right now." }, { status: 502 });
  }
}
