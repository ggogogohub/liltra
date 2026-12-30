import { resolveTrack } from "@/lib/resolve";
import { verifyToken } from "@/lib/token";
import { fetchUpstream, passthroughHeaders } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Same-origin byte-range relay for the audio-only MP4 stream. */
export async function GET(request: Request) {
  const payload = verifyToken(new URL(request.url).searchParams.get("t"));
  if (!payload || payload.k !== "a") {
    return new Response("Invalid or expired token.", { status: 400 });
  }
  const range = request.headers.get("range") ?? "bytes=0-";

  let upstream: Response;
  try {
    upstream = await fetchUpstream(payload.u, range, undefined, payload.g);
    if (upstream.status === 403 || upstream.status === 410) {
      // Stream URLs are short-lived and IP-bound; re-resolve once (Invidious chain first)
      // and retry with the fresh URL.
      const fresh = await resolveTrack(payload.v);
      if (fresh.audioUrl) upstream = await fetchUpstream(fresh.audioUrl, range, undefined, fresh.ua);
    }
  } catch (error) {
    console.warn(`[stream] ${payload.v}: ${error instanceof Error ? error.message : String(error)}`);
    return new Response("Upstream unavailable.", { status: 502 });
  }

  if (upstream.status !== 200 && upstream.status !== 206) {
    console.warn(`[stream] ${payload.v}: upstream HTTP ${upstream.status}`);
    return new Response(null, { status: upstream.status === 416 ? 416 : 502 });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: passthroughHeaders(upstream, "private, no-store"),
  });
}
