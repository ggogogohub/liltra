import { NextResponse } from "next/server";

import { getLyrics } from "@/lib/lyrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FIELD = 200;

// Used when playback goes through YouTube's embed and the relay never returns track metadata.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const title = (params.get("title") ?? "").trim().slice(0, MAX_FIELD);
  const author = (params.get("author") ?? "").trim().slice(0, MAX_FIELD);
  const duration = Number(params.get("duration") ?? 0);
  if (!title) {
    return NextResponse.json({ error: "Missing title." }, { status: 400 });
  }
  const lyrics = await getLyrics(title, author, Number.isFinite(duration) && duration > 0 ? duration : 0);
  return NextResponse.json({ lyrics }, { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } });
}
