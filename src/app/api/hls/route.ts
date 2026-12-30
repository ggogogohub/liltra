import { resolveTrack } from "@/lib/resolve";
import { hostAllowFor, signPayload, verifyToken } from "@/lib/token";
import { fetchUpstream, isManifest, passthroughHeaders, rewriteManifest } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Relays the HLS master/variant playlists (rewritten to stay on this origin) and media segments. */
export async function GET(request: Request) {
  const payload = verifyToken(new URL(request.url).searchParams.get("t"));
  if (!payload || payload.k !== "h") {
    return new Response("Invalid or expired token.", { status: 400 });
  }
  const range = request.headers.get("range");

  let upstream: Response;
  try {
    // Playlists are needed in full; segments honour the browser's byte range like any static file.
    upstream = await fetchUpstream(payload.u, isManifest(payload.u, null) ? null : range, isManifest(payload.u, null) ? 15000 : undefined, payload.g);
    if ((upstream.status === 403 || upstream.status === 410) && payload.m) {
      const fresh = await resolveTrack(payload.v);
      if (fresh.hlsUrl) upstream = await fetchUpstream(fresh.hlsUrl, null, 15000, fresh.ua);
    }
  } catch (error) {
    console.warn(`[hls] ${payload.v}: ${error instanceof Error ? error.message : String(error)}`);
    return new Response("Upstream unavailable.", { status: 502 });
  }
  if (!upstream.ok) {
    console.warn(`[hls] ${payload.v}: upstream HTTP ${upstream.status}`);
    return new Response(null, { status: upstream.status === 416 ? 416 : 502 });
  }

  const contentType = upstream.headers.get("content-type");
  if (isManifest(upstream.url || payload.u, contentType)) {
    const text = await upstream.text();
    const rewritten = rewriteManifest(text, upstream.url || payload.u, payload.v, (url, videoId) =>
      `/api/hls?t=${signPayload({ u: url, k: "h", v: videoId, g: payload.g, h: hostAllowFor(url) ?? payload.h })}`,
    );
    return new Response(rewritten, {
      status: 200,
      headers: { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "private, no-store" },
    });
  }

  const headers = passthroughHeaders(upstream, "private, max-age=3600, immutable");
  // googlevideo labels MPEG-TS segments as octet-stream; Safari's native HLS refuses them without the real type.
  const relayedType = headers.get("content-type");
  if (!relayedType || relayedType === "application/octet-stream") headers.set("content-type", "video/mp2t");
  return new Response(upstream.body, { status: upstream.status, headers });
}
