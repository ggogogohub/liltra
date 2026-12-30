import { NextResponse } from "next/server";

import { resolveTrack } from "@/lib/resolve";
import { hostAllowFor, signPayload } from "@/lib/token";
import type { PlayerResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export async function GET(request: Request) {
  const videoId = new URL(request.url).searchParams.get("v") ?? "";
  if (!VIDEO_ID.test(videoId)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }
  try {
    const player = await resolveTrack(videoId);
    const payload: PlayerResponse = {
      id: player.id,
      title: player.title,
      author: player.author,
      thumbnail: player.thumbnail,
      duration: player.duration,
      isLive: player.isLive,
      audio: player.audioUrl
        ? { url: `/api/stream?t=${signPayload({ u: player.audioUrl, k: "a", v: player.id, g: player.ua, h: hostAllowFor(player.audioUrl) })}` }
        : null,
      hls: player.hlsUrl
        ? { url: `/api/hls?t=${signPayload({ u: player.hlsUrl, k: "h", v: player.id, m: true, g: player.ua, h: hostAllowFor(player.hlsUrl) })}` }
        : null,
      lyrics: { synced: null, plain: null, source: null },
    };
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not resolve this video.";
    console.warn(`[player] ${videoId}: ${message}`);
    const gated = /confirm you.{1,3}re not a bot|LOGIN_REQUIRED/i.test(message);
    const userMessage = gated
      ? "YouTube is asking for a sign-in check from this network right now. Try another song."
      : "This video cannot be played right now. Try another one.";
    return NextResponse.json({ error: userMessage }, { status: 502 });
  }
}
