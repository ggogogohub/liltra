import type { Track } from "./types";

/**
 * Optional YouTube Data API v3 source for search and the trending/home feed.
 *
 * Enabled only when the operator sets YOUTUBE_DATA_API_KEY (their own Google Cloud key) in the
 * environment. When the key is absent, over quota, or any call fails, these functions return
 * null and the caller falls back silently to the InnerTube implementation — the app behaves
 * exactly as it did before this source existed.
 *
 * The Data API cannot return playable streams, so playback resolution (resolvePlayer and the
 * stream relay in innertube.ts) never uses it. Related/radio also stays on InnerTube: Data
 * API v3's relatedToVideoId parameter was deprecated and removed, so there is no supported
 * Data API equivalent.
 */

const BASE = "https://www.googleapis.com/youtube/v3";

function dataApiKey(): string {
  return process.env.YOUTUBE_DATA_API_KEY?.trim() || "";
}

export function hasDataApiKey(): boolean {
  return dataApiKey() !== "";
}

type Json = unknown;

function isRecord(value: Json): value is Record<string, Json> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: Json): string {
  return typeof value === "string" ? value : "";
}

/** Data API snippet text arrives HTML-escaped ("&amp;", "&#39;"); InnerTube text is plain. */
function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}

function pickThumbnail(thumbnails: Json): string {
  if (!isRecord(thumbnails)) return "";
  // "high" is 480px wide — the same rendition the InnerTube parser aims for on feed cards.
  for (const size of ["high", "medium", "default"]) {
    const thumb = thumbnails[size];
    if (isRecord(thumb) && typeof thumb.url === "string" && thumb.url) return thumb.url;
  }
  return "";
}

/** ISO 8601 duration ("PT1H2M3S") -> the "1:02:03" / "3:45" label Track carries. Zero -> "". */
function durationText(iso: Json): string {
  if (typeof iso !== "string") return "";
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return "";
  const total = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  if (total <= 0) return ""; // live streams / premieres report PT0S; InnerTube gives them no label either
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

interface VideoDetails {
  title: string;
  author: string;
  thumbnail: string;
  durationText: string;
}

async function dataApiGet(path: string, params: Record<string, string>, revalidate: number): Promise<Record<string, Json>> {
  const url = new URL(`${BASE}/${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  url.searchParams.set("key", dataApiKey());
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    next: { revalidate },
  });
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const body: Json = await res.json();
      if (isRecord(body) && isRecord(body.error)) {
        const errors = body.error.errors;
        const first = Array.isArray(errors) && isRecord(errors[0]) ? errors[0] : null;
        const detail = first ? str(first.reason) || str(first.message) : str(body.error.message);
        if (detail) reason = `${reason} (${detail})`;
      }
    } catch {
      // Keep the HTTP status as the reason.
    }
    throw new Error(`YouTube Data API ${path} returned ${reason}`);
  }
  const body: Json = await res.json();
  if (!isRecord(body)) throw new Error(`YouTube Data API ${path} returned an unexpected body`);
  return body;
}

/** videos.list details for a set of ids, keyed by id. One quota unit per call, any page size. */
async function fetchVideoDetails(ids: string[], revalidate: number): Promise<Map<string, VideoDetails>> {
  const details = new Map<string, VideoDetails>();
  if (ids.length === 0) return details;
  const data = await dataApiGet(
    "videos",
    { part: "contentDetails,snippet,statistics", id: ids.join(","), maxResults: String(ids.length) },
    revalidate,
  );
  const items = Array.isArray(data.items) ? data.items : [];
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const snippet = isRecord(item.snippet) ? item.snippet : {};
    const content = isRecord(item.contentDetails) ? item.contentDetails : {};
    details.set(item.id, {
      title: decodeEntities(str(snippet.title)),
      author: decodeEntities(str(snippet.channelTitle)),
      thumbnail: pickThumbnail(snippet.thumbnails) || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      durationText: durationText(content.duration),
    });
  }
  return details;
}

function toTrack(id: string, details: VideoDetails | undefined, snippet?: Record<string, Json>): Track | null {
  const title = details?.title || (snippet ? decodeEntities(str(snippet.title)) : "");
  if (!id || !title) return null;
  return {
    id,
    title,
    author: details?.author || (snippet ? decodeEntities(str(snippet.channelTitle)) : ""),
    thumbnail: details?.thumbnail || (snippet ? pickThumbnail(snippet.thumbnails) : "") || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    durationText: details?.durationText ?? "",
  };
}

/**
 * search.list (type=video, embeddable only) + videos.list for durations, in search order.
 * Returns null when the Data API is unavailable so the caller falls back to InnerTube.
 */
export async function searchVideosViaDataApi(query: string, limit = 28, revalidate = 900): Promise<Track[] | null> {
  if (!hasDataApiKey()) return null;
  try {
    const data = await dataApiGet(
      "search",
      {
        part: "snippet",
        q: query,
        type: "video",
        videoEmbeddable: "true",
        safeSearch: "moderate",
        maxResults: String(Math.min(50, Math.max(1, limit))),
      },
      revalidate,
    );
    const items = Array.isArray(data.items) ? data.items : [];
    const ids: string[] = [];
    const snippets = new Map<string, Record<string, Json>>();
    for (const item of items) {
      if (!isRecord(item) || !isRecord(item.id) || typeof item.id.videoId !== "string") continue;
      ids.push(item.id.videoId);
      if (isRecord(item.snippet)) snippets.set(item.id.videoId, item.snippet);
    }
    if (ids.length === 0) {
      console.warn(`[youtube-data] search "${query}": Data API returned no results, falling back to InnerTube`);
      return null;
    }
    let details = new Map<string, VideoDetails>();
    try {
      details = await fetchVideoDetails(ids, revalidate);
    } catch (error) {
      // Durations are a refinement (shelf filtering uses them); snippet-only tracks still serve.
      console.warn(`[youtube-data] search "${query}": videos.list failed (${error instanceof Error ? error.message : "request failed"}), using snippet data only`);
    }
    const tracks = ids
      .map((id) => toTrack(id, details.get(id), snippets.get(id)))
      .filter((track): track is Track => track !== null)
      .slice(0, limit);
    if (tracks.length === 0) return null;
    console.log(`[youtube-data] search "${query}" served by YouTube Data API v3 (${tracks.length} tracks)`);
    return tracks;
  } catch (error) {
    console.warn(
      `[youtube-data] search "${query}" unavailable (${error instanceof Error ? error.message : "request failed"}), falling back to InnerTube`,
    );
    return null;
  }
}

/**
 * videos.list?chart=mostPopular — the Data API trending feed. videos.list already carries
 * snippet + contentDetails, so no second call is needed. Null -> InnerTube home feed fallback.
 */
export async function getTrendingViaDataApi(limit = 24, revalidate = 1800): Promise<Track[] | null> {
  if (!hasDataApiKey()) return null;
  try {
    const data = await dataApiGet(
      "videos",
      {
        part: "contentDetails,snippet,statistics",
        chart: "mostPopular",
        regionCode: "US",
        maxResults: String(Math.min(50, Math.max(1, limit))),
      },
      revalidate,
    );
    const items = Array.isArray(data.items) ? data.items : [];
    const tracks: Track[] = [];
    for (const item of items) {
      if (!isRecord(item) || typeof item.id !== "string") continue;
      const snippet = isRecord(item.snippet) ? item.snippet : {};
      const content = isRecord(item.contentDetails) ? item.contentDetails : {};
      const track = toTrack(item.id, {
        title: decodeEntities(str(snippet.title)),
        author: decodeEntities(str(snippet.channelTitle)),
        thumbnail: pickThumbnail(snippet.thumbnails) || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
        durationText: durationText(content.duration),
      });
      if (track) tracks.push(track);
      if (tracks.length >= limit) break;
    }
    if (tracks.length === 0) {
      console.warn("[youtube-data] trending: Data API returned no results, falling back to InnerTube");
      return null;
    }
    console.log(`[youtube-data] trending/home served by YouTube Data API v3 (${tracks.length} tracks)`);
    return tracks;
  } catch (error) {
    console.warn(
      `[youtube-data] trending unavailable (${error instanceof Error ? error.message : "request failed"}), falling back to InnerTube`,
    );
    return null;
  }
}
