import type { Track } from "./types";
import { getTrendingViaDataApi, searchVideosViaDataApi } from "./youtube-data";

// Public YouTube web client key (same one shipped in the original app's RemoteConfigDefaults.plist).
// It is not a private credential; override with INNERTUBE_API_KEY if YouTube rotates it.
const API_KEY = process.env.INNERTUBE_API_KEY || "AIzaSyB-63vPrdThhKuerbB2N_l7Kwwcxj6yUAc";

// Public key of YouTube's web clients, shipped in every youtube.com page. The embedded-player
// clients are rejected with the app keys, so they carry this one instead.
const WEB_API_KEY = process.env.INNERTUBE_WEB_API_KEY || "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";

// Public key of YouTube's Android apps. Android clients presented the iOS app's key until now;
// a key/client mismatch is itself a bot signal, so Android clients carry their own platform key.
const ANDROID_API_KEY = process.env.INNERTUBE_ANDROID_API_KEY || "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w";

interface ClientDef {
  name: string;
  id: string;
  version: string;
  ua: string;
  context: Record<string, unknown>;
  /** API key override for clients YouTube only accepts under a different public key. */
  key?: string;
  /** Embedded-player clients: the request context must name the embedding page. */
  embed?: boolean;
}

const ANDROID_VR: ClientDef = {
  name: "ANDROID_VR",
  id: "28",
  version: "1.60.19",
  ua: "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3 Build/SQ3A.220605.009.A1) gzip",
  key: ANDROID_API_KEY,
  context: {
    client: {
      clientName: "ANDROID_VR",
      clientVersion: "1.60.19",
      androidSdkVersion: 32,
      osName: "Android",
      osVersion: "12",
      deviceMake: "Oculus",
      deviceModel: "Quest 3",
      hl: "en",
      gl: "US",
    },
  },
};

const IOS_PRODUCER: ClientDef = {
  name: "IOS_PRODUCER",
  id: "92",
  version: "0.147.945",
  ua: "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
  context: {
    client: {
      clientName: "IOS_PRODUCER",
      clientVersion: "0.147.945",
      deviceMake: "Apple",
      deviceModel: "iPhone16,2",
      osName: "iPhone",
      osVersion: "18.3.2.22D82",
      hl: "en",
      gl: "US",
    },
  },
};

const IOS_APP: ClientDef = {
  name: "IOS",
  id: "5",
  version: "21.26.4",
  ua: "com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
  context: {
    client: {
      clientName: "IOS",
      clientVersion: "21.26.4",
      deviceMake: "Apple",
      deviceModel: "iPhone16,2",
      osName: "iPhone",
      osVersion: "18.3.2.22D82",
      hl: "en",
      gl: "US",
    },
  },
};

// Current Android versions still stream anonymously from server IPs where older clients get a sign-in check.
const ANDROID_APP: ClientDef = {
  name: "ANDROID",
  id: "3",
  version: "21.26.364",
  ua: "com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip",
  key: ANDROID_API_KEY,
  context: {
    client: {
      clientName: "ANDROID",
      clientVersion: "21.26.364",
      androidSdkVersion: 30,
      osName: "Android",
      osVersion: "11",
      hl: "en",
      gl: "US",
    },
  },
};

// TV and web embedded players: YouTube serves these the same streams it serves the embed iframe,
// and historically bot-gates them far less than the app clients from datacenter IPs. Their formats
// are progressive (muxed) MP4, which an <audio> element plays fine.
const TV_EMBEDDED: ClientDef = {
  name: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
  id: "85",
  version: "2.0",
  ua: "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (Sony, BRAVIA 4K GB ATV3, Wired)",
  key: WEB_API_KEY,
  embed: true,
  context: {
    client: {
      clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
      clientVersion: "2.0",
      hl: "en",
      gl: "US",
    },
  },
};

const WEB_EMBEDDED: ClientDef = {
  name: "WEB_EMBEDDED_PLAYER",
  id: "56",
  version: "1.20240111.09.00",
  ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  key: WEB_API_KEY,
  embed: true,
  context: {
    client: {
      clientName: "WEB_EMBEDDED_PLAYER",
      clientVersion: "1.20240111.09.00",
      hl: "en",
      gl: "US",
    },
  },
};

// The music apps: for music videos these are one more door when the general clients are gated.
const ANDROID_MUSIC: ClientDef = {
  name: "ANDROID_MUSIC",
  id: "21",
  version: "8.06.54",
  ua: "com.google.android.apps.youtube.music/8.06.54 (Linux; U; Android 14; en_US; Pixel 8) gzip",
  key: ANDROID_API_KEY,
  context: {
    client: {
      clientName: "ANDROID_MUSIC",
      clientVersion: "8.06.54",
      androidSdkVersion: 34,
      osName: "Android",
      osVersion: "14",
      hl: "en",
      gl: "US",
    },
  },
};

const IOS_MUSIC: ClientDef = {
  name: "IOS_MUSIC",
  id: "26",
  version: "7.06.5",
  ua: "com.google.ios.youtubemusic/7.06.5 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
  context: {
    client: {
      clientName: "IOS_MUSIC",
      clientVersion: "7.06.5",
      deviceMake: "Apple",
      deviceModel: "iPhone16,2",
      osName: "iPhone",
      osVersion: "18.3.2.22D82",
      hl: "en",
      gl: "US",
    },
  },
};

export const PLAYER_USER_AGENT = IOS_PRODUCER.ua;

const SESSION_COOKIE = process.env.YOUTUBE_COOKIE?.trim() || "";

async function innertube(
  endpoint: "player" | "search" | "browse" | "next",
  body: unknown,
  client: ClientDef,
  revalidate?: number,
): Promise<Record<string, unknown>> {
  // Embedded-player clients must name the page that would embed them, or YouTube rejects the call.
  let payload: unknown = body;
  if (client.embed && isRecord(body) && isRecord(body.context)) {
    payload = { ...body, context: { ...body.context, thirdParty: { embedUrl: "https://www.youtube.com" } } };
  }
  const res = await fetch(
    `https://youtubei.googleapis.com/youtubei/v1/${endpoint}?key=${client.key ?? API_KEY}&prettyPrint=false`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": client.ua,
        "X-YouTube-Client-Name": client.id,
        "X-YouTube-Client-Version": client.version,
        Origin: "https://www.youtube.com",
        // Optional operator-supplied session: YouTube bot-gates anonymous /player calls from many IPs.
        ...(endpoint === "player" && SESSION_COOKIE ? { Cookie: SESSION_COOKIE } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
      ...(revalidate !== undefined ? { next: { revalidate } } : { cache: "no-store" as const }),
    },
  );
  if (!res.ok) throw new Error(`InnerTube ${endpoint} returned HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

// MARK: feed parsing

type Json = unknown;

function isRecord(value: Json): value is Record<string, Json> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function simpleOrRuns(node: Json): string {
  if (typeof node === "string") return node;
  if (!isRecord(node)) return "";
  if (typeof node.simpleText === "string") return node.simpleText;
  if (Array.isArray(node.runs)) {
    return node.runs
      .map((run) => (isRecord(run) && typeof run.text === "string" ? run.text : ""))
      .join("");
  }
  return "";
}

function childText(parent: Record<string, Json>, key: string): string {
  return simpleOrRuns(parent[key]);
}

/**
 * Feed cards render at 150–270 CSS px, so the smallest rendition at or above 480 px wide is sharp at 2x
 * without paying for a 1280 px poster on every tile.
 */
function sizedThumbnail(parent: Record<string, Json>, minWidth: number): string {
  const thumbs = isRecord(parent.thumbnail) ? parent.thumbnail.thumbnails : undefined;
  if (!Array.isArray(thumbs)) return "";
  let pick = "";
  let pickWidth = Number.POSITIVE_INFINITY;
  let largest = "";
  let largestWidth = -1;
  for (const thumb of thumbs) {
    if (!isRecord(thumb) || typeof thumb.url !== "string") continue;
    const width = typeof thumb.width === "number" ? thumb.width : 0;
    if (width >= minWidth && width < pickWidth) {
      pick = thumb.url;
      pickWidth = width;
    }
    if (width >= largestWidth) {
      largest = thumb.url;
      largestWidth = width;
    }
  }
  return pick || largest;
}

function durationLabel(renderer: Record<string, Json>): string {
  if (!("lengthText" in renderer)) return "";
  return simpleOrRuns(renderer.lengthText);
}

function rendererToTrack(renderer: Record<string, Json>): Track | null {
  const id = childText(renderer, "videoId");
  if (!id) return null;
  const title = childText(renderer, "title");
  const author =
    childText(renderer, "longBylineText") ||
    childText(renderer, "ownerText") ||
    childText(renderer, "shortBylineText");
  const thumb = sizedThumbnail(renderer, 480) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  return { id, title, author, thumbnail: thumb, durationText: durationLabel(renderer) };
}

export function parseFeed(root: Json, limit = 40): Track[] {
  const items: Track[] = [];
  const seen = new Set<string>();
  const visit = (node: Json): void => {
    if (items.length >= limit) return;
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
        if (items.length >= limit) return;
      }
      return;
    }
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if ((key === "compactVideoRenderer" || key === "videoRenderer" || key === "playlistPanelVideoRenderer") && isRecord(value)) {
        const track = rendererToTrack(value);
        if (track && !seen.has(track.id)) {
          seen.add(track.id);
          items.push(track);
        }
      }
      visit(value);
      if (items.length >= limit) return;
    }
  };
  visit(root);
  return items;
}

const HOME_TTL = 1800;
const SEARCH_TTL = 900;

export async function getHomeFeed(): Promise<Track[]> {
  // First source: YouTube Data API v3 mostPopular, when the operator has set YOUTUBE_DATA_API_KEY.
  // Null (no key / quota / any failure) falls back silently to InnerTube below.
  const viaDataApi = await getTrendingViaDataApi(24, HOME_TTL);
  if (viaDataApi) return viaDataApi;
  const data = await innertube("browse", { context: ANDROID_VR.context, browseId: "FEwhat_to_watch" }, ANDROID_VR, HOME_TTL);
  return parseFeed(data, 24);
}

export async function searchVideos(query: string, limit = 28): Promise<Track[]> {
  // First source: YouTube Data API v3 search, when YOUTUBE_DATA_API_KEY is set.
  // Playback resolution is unaffected — the Data API returns no streams, resolvePlayer stays InnerTube.
  const viaDataApi = await searchVideosViaDataApi(query, limit, SEARCH_TTL);
  if (viaDataApi) return viaDataApi;
  const data = await innertube("search", { context: ANDROID_VR.context, query }, ANDROID_VR, SEARCH_TTL);
  return parseFeed(data, limit);
}

/**
 * YouTube's own watch-next suggestions for a track — the same related list its apps turn into
 * autoplay/radio. Powers both the "similar next" continuation and the personalised home shelf.
 * YouTube gates datacenter IPs per client as well as per address, so — like resolvePlayer —
 * this walks several clients and takes the first list that comes back.
 */
const RELATED_CLIENTS: ClientDef[] = [ANDROID_VR, IOS_APP, ANDROID_APP, IOS_PRODUCER];

export async function getRelated(videoId: string): Promise<Track[]> {
  const failures: string[] = [];
  for (const client of RELATED_CLIENTS) {
    try {
      const data = await innertube("next", { context: client.context, videoId, racyCheckOk: true }, client);
      const tracks = parseFeed(data, 24).filter((track) => track.id !== videoId);
      if (tracks.length > 0) return tracks;
      failures.push(`${client.name}: no related tracks`);
    } catch (error) {
      failures.push(`${client.name}: ${error instanceof Error ? error.message : "request failed"}`);
    }
  }
  throw new Error(failures.join(" / ") || "Related tracks unavailable.");
}

// MARK: player resolution

export interface ResolvedPlayer {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  duration: number;
  isLive: boolean;
  audioUrl: string | null;
  hlsUrl: string | null;
  errorReason: string | null;
  /** User-Agent of the client that minted the stream URLs; the relay fetches with the same one. */
  ua: string;
  /** Which door resolved the track, for server logs: "invidious:<host>" or "innertube:<client>". */
  source?: string;
}

interface Format {
  url?: string;
  mimeType?: string;
  bitrate?: number;
  height?: number;
  contentLength?: string;
  approxDurationMs?: string;
}

function num(value: Json, fallback: number): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function str(value: Json): string {
  return typeof value === "string" ? value : "";
}

/**
 * Start-fast AAC (mp4a) audio-only track; browsers play it natively in an <audio> element.
 * Prefers the smallest tier at or above ~100 kbps (in practice the 128k stream): the rare
 * 256k tier doubles the bytes before first sound for no audible gain on phone speakers.
 */
function pickAudio(formats: Format[]): Format | null {
  const usable = formats
    .filter((f) => f.url && (f.mimeType ?? "").startsWith("audio/mp4") && (f.mimeType ?? "").includes("mp4a"))
    .map((f) => ({ f, br: num(f.bitrate, 0) }));
  if (usable.length === 0) return null;
  const atOrAbove = usable.filter((x) => x.br >= 100_000).sort((a, b) => a.br - b.br);
  if (atOrAbove.length > 0) return atOrAbove[0].f;
  return usable.sort((a, b) => b.br - a.br)[0].f;
}

function pickProgressive(formats: Format[]): Format | null {
  return (
    formats.find((f) => f.url && (f.mimeType ?? "").startsWith("video/mp4") && (f as { itag?: number }).itag === 18) ??
    formats.find((f) => f.url && (f.mimeType ?? "").startsWith("video/mp4")) ??
    null
  );
}

interface ClientAttempt {
  client: ClientDef;
  /** Video mode needs HLS; audio mode can also fall back to a muxed progressive file. */
  allowProgressive: boolean;
}

// Order matters: every client that fails pushes the track onto the YouTube embed, which iOS
// suspends in the background — so the walk starts with the clients YouTube gates least from
// server IPs (ANDROID_VR answers watch-next from this network while the iOS/Android app clients
// get a sign-in check) and ends with the embedded players as a last resort before the iframe.
const ATTEMPTS: ClientAttempt[] = [
  { client: ANDROID_VR, allowProgressive: true },
  { client: IOS_PRODUCER, allowProgressive: false },
  { client: IOS_APP, allowProgressive: false },
  { client: ANDROID_APP, allowProgressive: true },
  { client: ANDROID_MUSIC, allowProgressive: true },
  { client: IOS_MUSIC, allowProgressive: false },
  { client: TV_EMBEDDED, allowProgressive: true },
  { client: WEB_EMBEDDED, allowProgressive: true },
];

export async function resolvePlayer(videoId: string): Promise<ResolvedPlayer> {
  const failures: string[] = [];
  // YouTube's bot check is intermittent per request, not a hard wall: a client refused on the
  // first walk sometimes answers on an immediate second one, so the whole walk runs twice
  // before the track is given up to the embed.
  for (let walk = 0; walk < 2; walk++) {
    if (walk > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
    const found = await resolvePlayerOnce(videoId, failures);
    if (found) return found;
  }
  throw new Error(failures.join(" / ") || "Video unavailable.");
}

async function resolvePlayerOnce(videoId: string, failures: string[]): Promise<ResolvedPlayer | null> {
  // Clients run in parallel batches of four and the first success in a batch wins.
  // The walk used to be strictly sequential, so a gated track paid the SUM of every
  // client's failure time (8 clients x 12s timeouts, twice) before giving up; the
  // same clients are still all tried, in the same order of preference, just not
  // one-after-another.
  for (let i = 0; i < ATTEMPTS.length; i += 4) {
    const batch = ATTEMPTS.slice(i, i + 4);
    const results = await Promise.all(batch.map((attempt) => tryClient(videoId, attempt, failures)));
    const found = results.find((r) => r !== null);
    if (found) return found;
  }
  return null;
}

async function tryClient(videoId: string, { client, allowProgressive }: ClientAttempt, failures: string[]): Promise<ResolvedPlayer | null> {
    try {
      const data = await innertube(
        "player",
        { context: client.context, videoId, contentCheckOk: true, racyCheckOk: true },
        client,
      );
      const status = isRecord(data.playabilityStatus) ? data.playabilityStatus : {};
      const statusText = str(status.status);
      const details = isRecord(data.videoDetails) ? data.videoDetails : {};
      const streaming = isRecord(data.streamingData) ? data.streamingData : {};
      const adaptive = Array.isArray(streaming.adaptiveFormats) ? (streaming.adaptiveFormats as Format[]) : [];
      const progressive = Array.isArray(streaming.formats) ? (streaming.formats as Format[]) : [];
      const hlsUrl = str(streaming.hlsManifestUrl) || null;
      const audio = pickAudio(adaptive);
      let audioUrl = audio?.url ?? null;
      let duration = num(details.lengthSeconds, 0);
      if (!audioUrl && allowProgressive) {
        const muxed = pickProgressive(progressive);
        if (muxed?.url) {
          audioUrl = muxed.url;
          if (duration <= 0) duration = num(muxed.approxDurationMs, 0) / 1000;
        }
      }
      if (statusText === "OK" && audioUrl) {
        const id = str(details.videoId) || videoId;
        return {
          id,
          title: str(details.title),
          author: str(details.author),
          // Player art tops out near 300 CSS px; a 640 px rendition covers 2x displays without a 1280 px download.
          thumbnail: sizedThumbnail(details, 600) || `https://i.ytimg.com/vi/${id}/sddefault.jpg`,
          duration: duration > 0 ? duration : num(audio?.approxDurationMs, 0) / 1000,
          isLive: details.isLiveContent === true,
          audioUrl,
          hlsUrl,
          errorReason: null,
          ua: client.ua,
          source: `innertube:${client.name}`,
        };
      }
      failures.push(`${client.name}: ${statusText === "OK" ? "no playable audio stream" : str(status.reason) || statusText || "unavailable"}`);
    } catch (error) {
      failures.push(`${client.name}: ${error instanceof Error ? error.message : "request failed"}`);
    }
  return null;
}
