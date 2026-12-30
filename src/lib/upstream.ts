import { PLAYER_USER_AGENT } from "./innertube";

/** Headers googlevideo expects for stream URLs; the UA matches the client that minted the URL. */
export function upstreamHeaders(range?: string | null, ua?: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "User-Agent": ua || PLAYER_USER_AGENT,
    "Accept-Encoding": "identity",
    Origin: "https://www.youtube.com",
    Referer: "https://www.youtube.com/",
  };
  if (range) headers.Range = range;
  return headers;
}

export function fetchUpstream(url: string, range?: string | null, timeoutMs?: number, ua?: string | null): Promise<Response> {
  return fetch(url, {
    headers: upstreamHeaders(range, ua),
    redirect: "follow",
    cache: "no-store",
    ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
  });
}

const PASS_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified"];

/** Copies only the media headers a browser player needs; never forwards upstream cookies or CORS state. */
export function passthroughHeaders(upstream: Response, cacheControl: string): Headers {
  const headers = new Headers();
  for (const name of PASS_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("accept-ranges")) headers.set("accept-ranges", "bytes");
  headers.set("Cache-Control", cacheControl);
  return headers;
}

export function isManifest(url: string, contentType: string | null): boolean {
  if (contentType && /mpegurl/i.test(contentType)) return true;
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".m3u8");
  } catch {
    return false;
  }
}

/** Points every URI in an HLS playlist back at our signed /api/hls route. */
export function rewriteManifest(text: string, baseUrl: string, videoId: string, proxy: (absoluteUrl: string, videoId: string) => string): string {
  const proxied = (uri: string): string => {
    try {
      return proxy(new URL(uri, baseUrl).toString(), videoId);
    } catch {
      return uri;
    }
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (!line) return line;
      if (line.startsWith("#")) return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${proxied(uri)}"`);
      return proxied(line.trim());
    })
    .join("\n");
}
