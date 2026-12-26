import { NextResponse } from "next/server";

import { resolvePlayer } from "@/lib/innertube";
import { getLyrics } from "@/lib/lyrics";
import { signPayload } from "@/lib/token";
import type { PlayerResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export async function GET(request: Request) {
  const videoId = new URL(request.url).searchParams.get("v") ?? "";
  if (!VIDEO_ID.test(videoId)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }
  try {
    const player = await resolvePlayer(videoId);
    const lyrics = await getLyrics(player.title, player.author, player.duration);
    const payload: PlayerResponse = {
      id: player.id,
      title: player.title,
      author: player.author,
      thumbnail: player.thumbnail,
      duration: player.duration,
      isLive: player.isLive,
      audio: player.audioUrl
        ? { url: `/api/stream?t=${signPayload({ u: player.audioUrl, k: "a", v: player.id })}` }
        : null,
      hls: player.hlsUrl ? { url: `/api/hls?t=${signPayload({ u: player.hlsUrl, k: "h", v: player.id, m: true })}` } : null,
      lyrics,
    };
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not resolve this video.";
    console.warn(`[player] ${videoId}: ${message}`);
    return NextResponse.json({ error: "This video cannot be played right now. Try another one." }, { status: 502 });
  }
}
