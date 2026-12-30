"use client";

import type Hls from "hls.js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { evictCachedResolve, getCachedClientResolve, prefetchClientInvidious, resolveClientInvidious, stopStreamWarmers, warmClientInvidious } from "@/lib/client-invidious";
import { cleanAuthor, cleanTitle } from "@/lib/music";
import type { Lyrics, PlayerResponse, Track } from "@/lib/types";

export type Mode = "audio" | "video";

const LIKED_KEY = "liltra.liked.v1";
const RECENT_KEY = "liltra.recent.v1";
const MODE_KEY = "liltra.mode.v1";
const AUTOPLAY_KEY = "liltra.autoplay.v1";
const LEGACY_PREFIX = "ultra.";
const MAX_RECENT = 40;

// While a track is stuck on the YouTube embed (which iOS suspends in the background), the relay is retried
// on this schedule, then every 30 s for as long as the embed stays in charge; the moment it answers,
// playback hands over to the media element at the same position.
const RELAY_RETRY_DELAYS_MS = [6000, 12000, 20000, 30000];
const RELAY_RETRY_STEADY_MS = 30000;
const RELAY_RETRY_MAX_ATTEMPTS = 40;

// Minimal typings for the parts of the YouTube IFrame Player API used here.
interface YTLoadArgs {
  videoId: string;
  startSeconds?: number;
}
interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  loadVideoById: (args: YTLoadArgs) => void;
  cueVideoById: (args: YTLoadArgs) => void;
  stopVideo: () => void;
  destroy: () => void;
}
interface YTEvent {
  target: YTPlayer;
  data: number;
}
interface YTOptions {
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: YTEvent) => void;
    onStateChange?: (event: YTEvent) => void;
    onError?: (event: YTEvent) => void;
  };
}
type YTWindow = Window & { YT?: { Player: new (el: HTMLElement, options: YTOptions) => YTPlayer }; onYouTubeIframeAPIReady?: () => void };

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeApi(): Promise<void> {
  const w = window as YTWindow;
  if (w.YT?.Player) return Promise.resolve();
  if (!ytApiPromise) {
    ytApiPromise = new Promise<void>((resolve, reject) => {
      const previous = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        w.onYouTubeIframeAPIReady = previous;
        previous?.();
        resolve();
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error("YouTube player could not load."));
      };
      document.head.appendChild(script);
    });
  }
  return ytApiPromise;
}

function isTouchDevice(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

// 20 ms of silence: playing this inside a tap "unlocks" the audio element so iOS lets it start with sound later.
const SILENT_WAV =
  "data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YaAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";

function unlockAudio(audio: HTMLAudioElement): void {
  if (audio.dataset.unlocked) return;
  audio.dataset.unlocked = "1";
  try {
    audio.src = SILENT_WAV;
    void audio.play().catch(() => {
      // Unlocking is best-effort; relay playback still starts on the next tap.
    });
  } catch {
    // ignore
  }
}

interface PlayerFetchResult {
  ok: boolean;
  status: number | null;
  data: (PlayerResponse & { error?: string }) | null;
}

async function fetchPlayerData(videoId: string, signal?: AbortSignal): Promise<PlayerFetchResult> {
  try {
    const res = await fetch(`/api/player?v=${encodeURIComponent(videoId)}`, signal ? { signal } : undefined);
    const data = (await res.json().catch(() => null)) as (PlayerResponse & { error?: string }) | null;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: null, data: null };
  }
}

// Session resolve cache: a track resolved once this session replays with zero
// network calls. Server-chain entries stay safe because /api/stream re-resolves
// a dead upstream itself; client entries recover through the client-track path.
const SESSION_RESOLVE_TTL_MS = 30 * 60 * 1000;
const sessionResolveCache = new Map<string, { at: number; data: PlayerResponse; fromClient: boolean }>();

function sessionCachedResolve(videoId: string): { data: PlayerResponse; fromClient: boolean } | null {
  const hit = sessionResolveCache.get(videoId);
  if (!hit) return null;
  if (Date.now() - hit.at >= SESSION_RESOLVE_TTL_MS) {
    sessionResolveCache.delete(videoId);
    return null;
  }
  return { data: hit.data, fromClient: hit.fromClient };
}

interface PlayerActions {
  playQueue: (tracks: Track[], startIndex?: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setMode: (mode: Mode) => void;
  setExpanded: (open: boolean) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleAutoplay: () => void;
  toggleLike: (track: Track) => void;
  retry: () => void;
}

interface PlayerContextValue {
  current: Track | null;
  meta: PlayerResponse | null;
  queue: Track[];
  mode: Mode;
  playing: boolean;
  loading: boolean;
  error: string | null;
  time: number;
  duration: number;
  expanded: boolean;
  shuffle: boolean;
  repeat: boolean;
  autoplay: boolean;
  liked: Track[];
  recent: Track[];
  videoShowing: boolean;
  // True while YouTube's own embed player in this page is the audio source (relay was blocked by YouTube's sign-in check).
  embedActive: boolean;
  embedHostRef: RefObject<HTMLDivElement | null>;
  lyrics: Lyrics | null;
  hlsAvailable: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  actions: PlayerActions;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

function readList(key: string): Track[] {
  try {
    // Libraries saved before the rename live under the old "ultra." prefix; read them once so nobody loses their likes.
    const legacy = `${LEGACY_PREFIX}${key.slice("liltra.".length)}`;
    const raw = window.localStorage.getItem(key) ?? window.localStorage.getItem(legacy);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Track =>
        typeof item === "object" && item !== null && typeof (item as Track).id === "string" && typeof (item as Track).title === "string",
    );
  } catch {
    return [];
  }
}

function writeList(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: the in-memory list still works for this session.
  }
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Track | null>(null);
  const [meta, setMeta] = useState<PlayerResponse | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [mode, setModeState] = useState<Mode>("audio");
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const [liked, setLiked] = useState<Track[]>([]);
  const [recent, setRecent] = useState<Track[]>([]);
  const [videoShowing, setVideoShowing] = useState(false);
  const [embedActive, setEmbedActive] = useState(false);
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const lyricsTokenRef = useRef(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const embedHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const embedPollRef = useRef<number | null>(null);
  const embedGiveUpRef = useRef<number | null>(null);
  const ytReadyRef = useRef(false);
  const ytCreatingRef = useRef(false);
  // A track asked for before the player finished loading; applied in onReady.
  const embedPendingRef = useRef<{ videoId: string; startAt: number; autoplay: boolean } | null>(null);
  const handleEndedRef = useRef<() => void>(() => {});
  const loadTokenRef = useRef(0);
  // "audio" or "video": which element the last load/switching action targeted.
  const sourceRef = useRef<Mode>("audio");
  // Timestamp captured when leaving one element for the other, applied once the new element is ready.
  const resumeAtRef = useRef(0);
  const switchingRef = useRef(false);
  const relayRetryRef = useRef<number | null>(null);
  const handoverBusyRef = useRef(false);
  // Latest attemptRelayHandover, read by the embed player's callbacks (created before it exists).
  const handoverRef = useRef<((token: number, track: Track) => Promise<boolean>) | null>(null);
  // A background queue advance whose play() iOS refused; retried as soon as the page is visible again.
  const resumeOnVisibleRef = useRef(false);
  // Retries for a track that failed to resolve while the page was hidden (transient relay failures
  // must not stall a background queue until the listener opens the app again).
  const bgRetryRef = useRef<{ trackId: string; attempts: number; timer: number | null }>({ trackId: "", attempts: 0, timer: null });
  // True while loadTrack's client/server race is still unresolved. While it is, the embed
  // (started first, in the tap) may fail WITHOUT that failure becoming the track's visible
  // error — a real audio route can still win, and only a total failure surfaces it.
  const racePendingRef = useRef(false);
  const embedEarlyErrorRef = useRef<string | null>(null);
  // The track id the embed was last started for (this load), so loadTrack never starts it twice
  // and knows to retire it when a real audio route wins the race it started under.
  const embedStartedRef = useRef<string | null>(null);
  // A seamless embed -> audio handover in flight: the embed position captured at the moment the
  // winning stream started loading, plus the clock time of that moment. The audio element's
  // "playing" handler lands the stream at pos + elapsed (where the embed has reached by then)
  // and only then retires the embed — no restart at 0, no silent gap.
  const handoverPosRef = useRef<{ trackId: string; pos: number; at: number } | null>(null);
  // True once the embed has actually been heard (its player reported "playing") for the
  // current load. The handover landing may only credit the embed's elapsed time when this
  // is set — an embed that never became audible has not played any of the track, and
  // seeking the stream forward by the load time would skip seconds nobody heard.
  const embedAudibleRef = useRef(false);
  // The track currently playing from a client-side (phone-resolved) Invidious URL, and how many
  // times its stream has already been re-resolved after an error. Null for server-chain tracks.
  const clientTrackRef = useRef<{ trackId: string; retries: number; recovering?: boolean } | null>(null);
  // Latest client-track recovery, read by the audio element's error listener (created before it exists).
  const clientRecoveryRef = useRef<((token: number) => Promise<boolean>) | null>(null);
  // True after the screen-lock handover dropped video to the audio stream, so foregrounding can restore video.
  const bgDroppedRef = useRef(false);
  const radioBusyRef = useRef(false);
  // The track the latest continuation fetch belongs to; reset when a fresh queue starts.
  const radioForRef = useRef<string | null>(null);
  // Tracks whose similar songs have already been woven into the up-next queue.
  const insertedForRef = useRef<Set<string>>(new Set());

  const stateRef = useRef({ mode, queue, current, meta, playing, shuffle, repeat, autoplay, time, error, loading, duration, embedActive });
  stateRef.current = { mode, queue, current, meta, playing, shuffle, repeat, autoplay, time, error, loading, duration, embedActive };

  const destroyHls = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  }, []);

  const stopEmbedTimers = useCallback(() => {
    if (embedPollRef.current !== null) {
      window.clearInterval(embedPollRef.current);
      embedPollRef.current = null;
    }
    if (embedGiveUpRef.current !== null) {
      window.clearTimeout(embedGiveUpRef.current);
      embedGiveUpRef.current = null;
    }
  }, []);

  const stopRelayRetry = useCallback(() => {
    if (relayRetryRef.current !== null) {
      window.clearTimeout(relayRetryRef.current);
      relayRetryRef.current = null;
    }
  }, []);

  // Leaves embed mode but keeps the player alive so the next tap can start a video without loading anything.
  const destroyEmbed = useCallback(() => {
    stopEmbedTimers();
    stopRelayRetry();
    embedPendingRef.current = null;
    embedStartedRef.current = null;
    embedAudibleRef.current = false;
    const player = ytPlayerRef.current;
    if (ytReadyRef.current) {
      try {
        player?.stopVideo();
      } catch {
        // Player iframe not ready yet; the pending load was cleared above.
      }
    }
    setEmbedActive(false);
  }, [stopEmbedTimers, stopRelayRetry]);

  // Lyrics load separately from /api/player so playback never waits on the lyric providers.
  const fetchLyrics = useCallback((token: number, title: string, author: string, duration: number) => {
    const request = ++lyricsTokenRef.current;
    const params = new URLSearchParams({ title, author, duration: String(Math.max(0, Math.round(duration || 0))) });
    void fetch(`/api/lyrics?${params}`)
      .then((res) => (res.ok ? (res.json() as Promise<{ lyrics: Lyrics }>) : null))
      .then((body) => {
        if (token === loadTokenRef.current && request === lyricsTokenRef.current && body) setLyrics(body.lyrics);
      })
      .catch(() => {
        // Lyrics are optional; playback does not depend on them.
      });
  }, []);

  const addRecent = useCallback((track: Track) => {
    setRecent((prev) => {
      const next = [track, ...prev.filter((t) => t.id !== track.id)].slice(0, MAX_RECENT);
      writeList(RECENT_KEY, next);
      return next;
    });
  }, []);

  // MARK: loading a track

  const startAudio = useCallback(
    (data: PlayerResponse, startAt: number, autoplay: boolean) => {
      const audio = audioRef.current;
      if (!audio || !data.audio) return;
      destroyHls();
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      sourceRef.current = "audio";
      setVideoShowing(false);
      stopStreamWarmers();
      resumeAtRef.current = startAt;
      audio.src = data.audio.url;
      audio.load();
      if (autoplay) {
        void audio.play().catch((err: unknown) => {
          if (err instanceof Error && err.name === "NotAllowedError") {
            // A background queue advance iOS still refused: do not die silently — retry the moment
            // the page is visible again (the element was unlocked by the first tap, so it can start).
            if (document.visibilityState === "hidden") {
              resumeOnVisibleRef.current = true;
              switchingRef.current = false;
              setLoading(false);
              return;
            }
            // iOS refused to start outside a tap: hand playback back to the embed that is already running.
            if (stateRef.current.embedActive && ytPlayerRef.current) {
              try {
                ytPlayerRef.current.playVideo();
              } catch {
                // Embed not ready; the error below still tells the listener what to do.
              }
              setLoading(false);
              setPlaying(true);
              return;
            }
            switchingRef.current = false;
            setLoading(false);
            setPlaying(false);
            setError("Tap play to start listening.");
            return;
          }
          if (switchingRef.current) return;
          // Seamless-handover safety net: the embed is still audible (it is only retired
          // when this element fires "playing"), so any start failure here falls back to
          // it silently instead of surfacing an error over playing music.
          if (stateRef.current.embedActive && ytPlayerRef.current) {
            try {
              ytPlayerRef.current.playVideo();
            } catch {
              // Embed not ready; the error below still tells the listener what to do.
            }
            setLoading(false);
            setPlaying(true);
            return;
          }
          setLoading(false);
          setPlaying(false);
          setError("Playback could not start. Try again.");
        });
      } else {
        switchingRef.current = false;
      }
    },
    [destroyHls],
  );

  const startVideo = useCallback(
    async (data: PlayerResponse, startAt: number, autoplay: boolean): Promise<boolean> => {
      const video = videoRef.current;
      if (!video || !data.hls) return false;
      const audio = audioRef.current;
      audio?.pause();
      destroyHls();
      sourceRef.current = "video";
      resumeAtRef.current = startAt;
      setVideoShowing(true);

      const applyStart = () => {
        try {
          if (startAt > 0 && Number.isFinite(video.duration) && startAt < video.duration) video.currentTime = startAt;
        } catch {
          // Seeking before the media is seekable is harmless; playback simply starts at zero.
        }
        if (autoplay) {
          void video.play().catch((err: unknown) => {
            if (switchingRef.current) return;
            setLoading(false);
            setPlaying(false);
            setError(err instanceof Error && err.name === "NotAllowedError" ? "Tap play to start watching." : "Video could not start. Switch back to audio and try again.");
          });
        }
      };

      // Chrome on macOS claims it can play HLS natively, then fails to demux it, so hls.js goes first
      // whenever Media Source is available. Native playback is kept for Safari versions without MSE.
      let HlsCtor: (typeof import("hls.js"))["default"] | null = null;
      try {
        const mod = await import("hls.js");
        if (mod.default.isSupported()) HlsCtor = mod.default;
      } catch {
        HlsCtor = null;
      }

      if (!HlsCtor) {
        if (!video.canPlayType("application/vnd.apple.mpegurl")) {
          setVideoShowing(false);
          return false;
        }
        video.src = data.hls.url;
        video.load();
        video.onloadedmetadata = () => {
          video.onloadedmetadata = null;
          applyStart();
        };
        return true;
      }

      try {
        // startPosition makes the stream itself begin at the switch point; seeking after MANIFEST_PARSED
        // was unreliable because the duration is not known yet at that moment, so switches restarted at 0.
        const hls = new HlsCtor({ enableWorker: true, backBufferLength: 30, startPosition: startAt > 0 ? startAt : -1 });
        hlsRef.current = hls;
        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => applyStart());
        hls.on(HlsCtor.Events.ERROR, (_event, details) => {
          if (!details.fatal || hlsRef.current !== hls) return;
          if (details.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          destroyHls();
          setVideoShowing(false);
          setLoading(false);
          setError("Video is unavailable for this track right now. Audio still works.");
        });
        hls.loadSource(data.hls.url);
        hls.attachMedia(video);
        return true;
      } catch {
        setVideoShowing(false);
        return false;
      }
    },
    [destroyHls],
  );

  // iOS only starts media with sound while the tap that caused it is still being handled, so the embed player
  // is created ahead of time (pre-warmed on phones) and started with loadVideoById inside the tap itself.
  const ensureEmbedPlayer = useCallback(() => {
    if (ytPlayerRef.current || ytCreatingRef.current) return;
    const wrapper = embedHostRef.current;
    if (!wrapper) return;
    ytCreatingRef.current = true;
    void loadYouTubeApi()
      .then(() => {
        const api = (window as YTWindow).YT;
        if (!api || ytPlayerRef.current) return;
        // The IFrame API swaps the element it is given for an iframe, so the element is created here and React never owns it.
        const host = document.createElement("div");
        wrapper.replaceChildren(host);
        ytPlayerRef.current = new api.Player(host, {
          playerVars: { autoplay: 0, playsinline: 1, rel: 0, modestbranding: 1, origin: window.location.origin },
          events: {
            onReady: (event) => {
              const player = event.target;
              ytPlayerRef.current = player;
              ytReadyRef.current = true;
              const total = player.getDuration();
              if (Number.isFinite(total) && total > 0) setDuration(total);
              const pending = embedPendingRef.current;
              embedPendingRef.current = null;
              if (pending && stateRef.current.embedActive) {
                const startSeconds = Math.max(0, pending.startAt);
                if (pending.autoplay) {
                  player.loadVideoById({ videoId: pending.videoId, startSeconds });
                  embedGiveUpRef.current = window.setTimeout(() => {
                    if (!stateRef.current.playing) setLoading(false);
                  }, 4000);
                } else {
                  player.cueVideoById({ videoId: pending.videoId, startSeconds });
                  switchingRef.current = false;
                  setLoading(false);
                }
              }
            },
            onStateChange: (event) => {
              if (event.data === 1) {
                embedAudibleRef.current = true;
                switchingRef.current = false;
                setLoading(false);
                setPlaying(true);
                setError(null);
                // The embed is audible, so the relay gets an immediate fresh chance to take over:
                // every second on the embed is a second that dies when the screen locks.
                // While the tap's own race is still running it IS that chance — do not spawn
                // a competing /api/player fetch alongside it.
                const embedTrack = stateRef.current.current;
                if (embedTrack && handoverRef.current && !racePendingRef.current) void handoverRef.current(loadTokenRef.current, embedTrack);
                if (embedGiveUpRef.current !== null) {
                  window.clearTimeout(embedGiveUpRef.current);
                  embedGiveUpRef.current = null;
                }
                if (embedPollRef.current === null) {
                  embedPollRef.current = window.setInterval(() => {
                    const active = ytPlayerRef.current;
                    if (!active) return;
                    setTime(active.getCurrentTime());
                    const total = active.getDuration();
                    if (Number.isFinite(total) && total > 0) setDuration(total);
                  }, 500);
                }
              } else if (event.data === 2) {
                setPlaying(false);
              } else if (event.data === 0) {
                setPlaying(false);
                handleEndedRef.current();
              }
            },
            onError: (event) => {
              stopEmbedTimers();
              const message =
                event.data === 101 || event.data === 150
                  ? "The owner of this video does not allow playback outside YouTube. Try another track."
                  : "YouTube could not play this video here. Try another track.";
              if (racePendingRef.current) {
                // The embed was started first, in the tap, while the real
                // audio routes are still racing. Its failure is NOT the track's verdict yet:
                // record it and keep the loading state — loadTrack surfaces it only if every
                // audio route fails too, and a route that wins later clears it by playing.
                embedEarlyErrorRef.current = message;
                return;
              }
              switchingRef.current = false;
              setLoading(false);
              setPlaying(false);
              setError(message);
            },
          },
        });
      })
      .catch((err: unknown) => {
        if (stateRef.current.embedActive) {
          if (racePendingRef.current) {
            // The embed was started first, in parallel with the audio race; its load
            // failure is not the track's verdict while a real audio route may still
            // win — record it like an early embed error (see the player's onError).
            embedEarlyErrorRef.current = err instanceof Error ? err.message : "YouTube player could not load.";
            return;
          }
          switchingRef.current = false;
          setLoading(false);
          setError(err instanceof Error ? err.message : "YouTube player could not load.");
        }
      })
      .finally(() => {
        ytCreatingRef.current = false;
      });
  }, [stopEmbedTimers]);

  // YouTube's relay is refused for some videos depending on the server's network; YouTube's own embedded
  // player runs on the listener's connection instead, the same way YouTube's site and apps play them.
  const startEmbed = useCallback(
    (trackId: string, startAt: number, autoplay: boolean) => {
      switchingRef.current = true;
      setLoading(true);
      setPlaying(false);
      setTime(startAt);
      setDuration(0);
      setEmbedActive(true);
      embedStartedRef.current = trackId;
      embedAudibleRef.current = false;
      const startSeconds = Math.max(0, startAt);
      const player = ytPlayerRef.current;
      if (player && ytReadyRef.current) {
        embedPendingRef.current = null;
        stopEmbedTimers();
        try {
          if (autoplay) {
            player.loadVideoById({ videoId: trackId, startSeconds });
            embedGiveUpRef.current = window.setTimeout(() => {
              if (!stateRef.current.playing) setLoading(false);
            }, 4000);
          } else {
            player.cueVideoById({ videoId: trackId, startSeconds });
            switchingRef.current = false;
            setLoading(false);
          }
        } catch {
          embedPendingRef.current = { videoId: trackId, startAt, autoplay };
        }
        return;
      }
      embedPendingRef.current = { videoId: trackId, startAt, autoplay };
      ensureEmbedPlayer();
    },
    [ensureEmbedPlayer, stopEmbedTimers],
  );

  // One more chance for the relay while the embed is the audible source. If it answers now, playback moves
  // onto the media element at the embed's current position; the element keeps playing in the background,
  // which the embed never can on iOS. Returns true when the handover was started.
  const attemptRelayHandover = useCallback(
    async (token: number, track: Track): Promise<boolean> => {
      if (!stateRef.current.embedActive || handoverBusyRef.current) return false;
      handoverBusyRef.current = true;
      try {
        return await runRelayHandover(token, track);
      } finally {
        handoverBusyRef.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const runRelayHandover = useCallback(
    async (token: number, track: Track): Promise<boolean> => {
      if (!stateRef.current.embedActive) return false;
      let res: Response | null = null;
      let data: (PlayerResponse & { error?: string }) | null = null;
      try {
        res = await fetch(`/api/player?v=${encodeURIComponent(track.id)}`);
        data = (await res.json()) as PlayerResponse & { error?: string };
      } catch {
        res = null;
      }
      if (token !== loadTokenRef.current) return false;
      if (!res?.ok || !data?.audio) return false;
      if (!stateRef.current.embedActive) return false;
      const player = ytPlayerRef.current;
      let at = stateRef.current.time;
      try {
        if (player && ytReadyRef.current) {
          const embedTime = player.getCurrentTime();
          if (Number.isFinite(embedTime) && embedTime > 0) at = embedTime;
        }
      } catch {
        // Embed mid-load; the state clock is close enough.
      }
      const wasPlaying = stateRef.current.playing;
      setMeta(data);
      setDuration(data.duration);
      void fetchLyrics(token, data.title, data.author, data.duration);
      // SEAMLESS HANDOVER: the embed is NOT paused first — pausing it here was the audible
      // hole (and the position restart) in the old handover. The element starts at the
      // embed's position and the embed keeps sounding until the element fires "playing";
      // that handler lands the stream where the embed has reached and only then retires it.
      handoverPosRef.current = { trackId: track.id, pos: at, at: performance.now() };
      if (stateRef.current.mode === "video" && data.hls) {
        const started = await startVideo(data, at, wasPlaying);
        if (token !== loadTokenRef.current) return false;
        if (!started) startAudio(data, at, wasPlaying);
      } else {
        startAudio(data, at, wasPlaying);
      }
      // Paused handover: retire the embed now so the controls drive the loaded element, not the iframe.
      if (!wasPlaying) {
        handoverPosRef.current = null;
        destroyEmbed();
      }
      return true;
    },
    [destroyEmbed, fetchLyrics, startAudio, startVideo],
  );

  const scheduleRelayRetry = useCallback(
    (token: number, track: Track, attempt: number) => {
      stopRelayRetry();
      // Never give up while the embed is in charge: it cannot play in the background, so a relay
      // that answers minutes later is still the difference between music and silence after a lock.
      if (attempt > RELAY_RETRY_MAX_ATTEMPTS) return;
      const delay = attempt < RELAY_RETRY_DELAYS_MS.length ? RELAY_RETRY_DELAYS_MS[attempt] : RELAY_RETRY_STEADY_MS;
      relayRetryRef.current = window.setTimeout(() => {
        relayRetryRef.current = null;
        if (token !== loadTokenRef.current || !stateRef.current.embedActive) return;
        void attemptRelayHandover(token, track).then((handed) => {
          if (!handed && token === loadTokenRef.current && stateRef.current.embedActive) {
            scheduleRelayRetry(token, track, attempt + 1);
          }
        });
      }, delay);
    },
    [attemptRelayHandover, stopRelayRetry],
  );

  handoverRef.current = attemptRelayHandover;

  // The race won while the embed (started first, in the tap) is already the audible source:
  // move to the persistent audio element seamlessly. The embed's live position is captured,
  // the stream starts there, and the embed keeps sounding until the element fires "playing" —
  // that handler corrects the stream to the position the embed has reached by then and only
  // then retires the embed. No restart at 0, no silent gap, no double start.
  const beginEmbedHandover = useCallback(
    (trackId: string, data: PlayerResponse, startAt: number, autoplay: boolean) => {
      stopRelayRetry(); // The winning stream is in hand; no more relay retries are needed.
      let pos = startAt;
      try {
        const player = ytPlayerRef.current;
        if (player && ytReadyRef.current) {
          const embedTime = player.getCurrentTime();
          if (Number.isFinite(embedTime) && embedTime > pos) pos = embedTime;
        }
      } catch {
        // Embed mid-load; the state clock below is the best position available.
      }
      if (stateRef.current.time > pos) pos = stateRef.current.time;
      handoverPosRef.current = { trackId, pos, at: performance.now() };
      startAudio(data, pos, autoplay);
    },
    [startAudio, stopRelayRetry],
  );

  // Latency: while a track plays, resolve the up-next track(s) on the phone so
  // Next (or the background queue advance) starts from cache with zero network
  // calls. Prefetch shares the resolve cache and in-flight dedupe, so it never
  // duplicates a request the tap itself would make.
  const prefetchUpNext = useCallback(() => {
    const { queue: q, current: c } = stateRef.current;
    if (!c) return;
    const idx = q.findIndex((t) => t.id === c.id);
    if (idx < 0) return;
    const nextTrack = q[idx + 1];
    if (nextTrack) prefetchClientInvidious(nextTrack.id);
    if (nextTrack) {
      // YouTube warm-up: while the embed sits idle (it is not the audible source), cue the
      // up-next track's video in it. Cueing never autoplays and makes no sound; it means a
      // later embed-first start for that track is a play() on an already-loaded video
      // instead of a cold loadVideoById. Skipped whenever the embed is busy or spoken for.
      window.setTimeout(() => {
        if (stateRef.current.embedActive || stateRef.current.current?.id !== c.id) return;
        if (embedStartedRef.current === nextTrack.id) return;
        const player = ytPlayerRef.current;
        if (!player || !ytReadyRef.current) return;
        try {
          player.cueVideoById({ videoId: nextTrack.id, startSeconds: 0 });
        } catch {
          // Warm-up only; a failed cue changes nothing.
        }
      }, 2500);
    }
    const second = q[idx + 2];
    if (second) {
      window.setTimeout(() => {
        // Only spend the request if the listener is still on the same track.
        if (stateRef.current.current?.id === c.id) prefetchClientInvidious(second.id);
      }, 1500);
    }
  }, []);

  // One similar-songs lookup; shared by the up-next weaving and the end-of-queue continuation.
  const radioItems = useCallback(async (trackId: string): Promise<Track[]> => {
    const res = await fetch(`/api/radio?v=${encodeURIComponent(trackId)}`);
    if (!res.ok) throw new Error("Similar songs unavailable.");
    const body = (await res.json()) as { items?: Track[] };
    return Array.isArray(body.items) ? body.items : [];
  }, []);

  // Similar-songs continuation: appends YouTube's watch-next picks for a track to the end of the
  // queue. Guarded per track so the prefetch and the track-end handler cannot stack fetches.
  const fetchContinuation = useCallback(
    async (trackId: string): Promise<number> => {
      if (radioBusyRef.current || radioForRef.current === trackId) return 0;
      radioBusyRef.current = true;
      radioForRef.current = trackId;
      try {
        const items = await radioItems(trackId);
        const q = stateRef.current.queue;
        const known = new Set(q.map((t) => t.id));
        const fresh = items.filter((t) => !known.has(t.id)).slice(0, 12);
        if (fresh.length === 0) return 0;
        const nextQueue = [...q, ...fresh];
        setQueue(nextQueue);
        stateRef.current.queue = nextQueue;
        prefetchUpNext();
        return fresh.length;
      } catch {
        radioForRef.current = null; // A failed fetch may be retried by a later trigger.
        return 0;
      } finally {
        radioBusyRef.current = false;
      }
    },
    [radioItems, prefetchUpNext],
  );

  // The heart of "up next should sound like this one": when a track starts, weave its similar
  // songs in directly behind it, so whatever plays next matches its genre and language instead
  // of whatever happened to sit next in the list it was tapped from. The rest of the tapped list
  // still follows after the similars. Runs once per track per queue.
  const insertSimilarsFor = useCallback(
    (track: Track) => {
      if (!stateRef.current.autoplay || insertedForRef.current.has(track.id)) return;
      insertedForRef.current.add(track.id);
      void radioItems(track.id)
        .then((items) => {
          // Only reshape the queue if this track is still the one playing.
          const { queue: q, current: c } = stateRef.current;
          if (!c || c.id !== track.id) return;
          const idx = q.findIndex((t) => t.id === track.id);
          if (idx < 0 || q.length - idx > 40) return;
          const known = new Set(q.map((t) => t.id));
          const fresh = items.filter((t) => !known.has(t.id)).slice(0, 4);
          if (fresh.length === 0) return;
          const nextQueue = [...q.slice(0, idx + 1), ...fresh, ...q.slice(idx + 1)];
          setQueue(nextQueue);
          stateRef.current.queue = nextQueue;
          prefetchUpNext();
        })
        .catch(() => {
          insertedForRef.current.delete(track.id); // A later play of this track may try again.
        });
    },
    [radioItems, prefetchUpNext],
  );

  // Prefetch the continuation while the last-but-one track is still playing, so the queue is
  // already longer by the time the listener reaches its end.
  const ensureContinuationFor = useCallback(
    (track: Track) => {
      if (!stateRef.current.autoplay) return;
      const q = stateRef.current.queue;
      const idx = q.findIndex((t) => t.id === track.id);
      if (idx < 0 || q.length - 1 - idx > 1) return;
      void fetchContinuation(track.id);
    },
    [fetchContinuation],
  );

  // A client-resolved stream died (googlevideo URLs expire): re-resolve on the phone once and
  // resume at the saved position; if that fails too, fall back to the server chain for this track.
  // Returns false only when every route failed, so the caller can show the usual error.
  const recoverClientTrack = useCallback(
    async (token: number): Promise<boolean> => {
      const track = stateRef.current.current;
      const audio = audioRef.current;
      const rec = clientTrackRef.current;
      if (!track || !audio || !rec || rec.trackId !== track.id) return false;
      const at = Number.isFinite(audio.currentTime) && audio.currentTime > 0 ? audio.currentTime : stateRef.current.time;
      const wasPlaying = stateRef.current.playing || !audio.paused;
      if (rec.retries < 1) {
        rec.retries += 1;
        const data = await resolveClientInvidious(track.id, { fresh: true }).catch(() => null);
        if (token !== loadTokenRef.current) return true;
        if (data?.audio) {
          // Replace the (just-evicted) session entry with the fresh resolve,
          // so the next tap starts from this URL, not a re-resolve or a corpse.
          sessionResolveCache.set(track.id, { at: Date.now(), data, fromClient: true });
          setMeta(data);
          setDuration(data.duration);
          startAudio(data, at, wasPlaying);
          return true;
        }
      }
      clientTrackRef.current = null;
      try {
        const res = await fetch(`/api/player?v=${encodeURIComponent(track.id)}`);
        const data = (await res.json()) as PlayerResponse & { error?: string };
        if (token !== loadTokenRef.current) return true;
        if (res.ok && data?.audio) {
          sessionResolveCache.set(track.id, { at: Date.now(), data, fromClient: false });
          setMeta(data);
          setDuration(data.duration);
          startAudio(data, at, wasPlaying);
          return true;
        }
      } catch {
        // Every route failed; the error listener shows the standard message.
      }
      return false;
    },
    [startAudio],
  );
  clientRecoveryRef.current = recoverClientTrack;

  const loadTrack = useCallback(
    async (track: Track, autoplay: boolean, startAt = 0) => {
      const token = ++loadTokenRef.current;
      const audio = audioRef.current;
      const video = videoRef.current;
      switchingRef.current = true;
      racePendingRef.current = false;
      embedEarlyErrorRef.current = null;
      handoverPosRef.current = null;
      stopRelayRetry();
      bgDroppedRef.current = false;
      setLoading(true);
      setError(null);
      setPlaying(false);
      setTime(startAt);
      setDuration(0);
      destroyHls();
      destroyEmbed();
      audio?.pause();
      if (audio) {
        audio.removeAttribute("src");
        audio.load();
      }
      video?.pause();
      if (video) {
        video.removeAttribute("src");
        video.load();
      }
      setVideoShowing(false);
      setMeta(null);
      setLyrics(null);
      stateRef.current.meta = null;
      clientTrackRef.current = null;
      setCurrent(track);
      addRecent(track);
      ensureContinuationFor(track);
      insertSimilarsFor(track);

      // EMBED FIRST (Sonu's order, 30 Dec): on his phone the perceived path was "seconds of
      // analysing, then YouTube starts and plays quickly" — the embed was the FASTEST audible
      // start all along, held back as last resort behind the whole resolve race. So now the
      // order is: a CACHED audio stream still wins instantly (it is the only source that
      // survives a screen lock, and starting the embed too would double-start); on a cache
      // miss the embed starts immediately, inside the tap, while the audio race runs in
      // parallel — and when the stream lands, playback hands over seamlessly at the embed's
      // live position (see beginEmbedHandover), so the listener ends up on the lock-safe
      // source without a restart or a gap. If the stream never lands, the embed simply
      // keeps playing in the foreground, with the relay retry still chasing a handover.
      // The audio element is unlocked inside the tap (a 20 ms silent clip), which is what
      // lets its play() succeed when the stream answers a moment later.
      const touch = isTouchDevice();
      const hidden = document.visibilityState === "hidden";
      if (touch && audio) unlockAudio(audio);
      // A track starting while the page is hidden (the queue advancing in the background) must
      // land on the audio element even in Video mode — a hidden <video> is suspended by iOS.
      // Foregrounding then restores the picture via the visibility handler.
      if (hidden && stateRef.current.mode === "video") bgDroppedRef.current = true;

      // The twist: resolve on the phone first. Every server in the chain sits on an address
      // YouTube or the Invidious instance's front door gates; the listener's own connection is
      // not gated, and the instance answers browsers cross-origin. So in audio mode the browser
      // asks the instance directly and the audio element plays the googlevideo URL itself (a
      // media element needs no CORS to play). Any failure falls through to the server chain
      // below, unchanged. Foreground video mode stays on the server chain (it needs HLS).
      const videoForeground = stateRef.current.mode === "video" && !hidden;
      let server: PlayerFetchResult | null = null;

      if (!videoForeground) {
        // THE BINDING FIX: resolution is bound to RENDER, not to the tap (see
        // render-prefetch). Lists resolve their tracks as they render, so by
        // tap time the stream URL is normally already in a cache. Both cache
        // reads below are SYNCHRONOUS — no await sits between the tap and
        // startAudio on this path, so src is set and play() is called inside
        // the tap's own task, like the track was waiting for the click.
        const sessionHit = sessionCachedResolve(track.id);
        const clientHit = sessionHit ? null : getCachedClientResolve(track.id);
        const cached = sessionHit ?? (clientHit?.audio ? { data: clientHit, fromClient: true } : null);
        if (cached) {
          if (!sessionHit) {
            sessionResolveCache.set(track.id, { at: Date.now(), data: cached.data, fromClient: true });
          }
          clientTrackRef.current = cached.fromClient ? { trackId: track.id, retries: 0 } : null;
          if (bgRetryRef.current.timer !== null) {
            window.clearTimeout(bgRetryRef.current.timer);
            bgRetryRef.current.timer = null;
          }
          bgRetryRef.current.attempts = 0;
          setMeta(cached.data);
          setDuration(cached.data.duration);
          void fetchLyrics(token, cached.data.title, cached.data.author, cached.data.duration);
          startAudio(cached.data, startAt, autoplay);
          prefetchUpNext();
          return;
        }

        // Race, don't queue: the phone resolve and the server chain run at the
        // same time and the first playable answer wins; the loser is aborted.
        // These used to run strictly in sequence, so a slow instance burned its
        // whole timeout before the server even started — the "ages to play,
        // and flaky" Sonu reported. Either route failing alone changes nothing:
        // only when BOTH have failed does the embed (already playing, see below)
        // become the track's source for good.
        const ctl = new AbortController();
        const serverPromise = fetchPlayerData(track.id, ctl.signal);
        const clientPromise = resolveClientInvidious(track.id).catch(() => null);
        // EMBED FIRST: the embed starts NOW, synchronously inside the tap — not at a
        // deadline. It is the fastest audible start the listener has (YouTube's own
        // player on their own connection), and the race keeps running in parallel
        // underneath it. racePending stays true until the race settles, so an embed
        // failure in this window is recorded, not shown (see the embed player's
        // onError): embed-first must not resurrect the instant "Couldn't play" that
        // the deadline wave buried. The relay retry is armed from the start, so a
        // race that fails entirely still hands over the moment any later retry lands.
        racePendingRef.current = true;
        embedEarlyErrorRef.current = null;
        if (!hidden && autoplay) {
          startEmbed(track.id, startAt, autoplay);
          scheduleRelayRetry(token, track, 0);
        }
        const outcome = await new Promise<
          | { who: "client"; data: PlayerResponse }
          | { who: "server" | "none"; result: PlayerFetchResult }
        >((resolveRace) => {
          let clientDone = false;
          let serverResult: PlayerFetchResult | null = null;
          clientPromise.then((clientData) => {
            if (clientData?.audio) {
              resolveRace({ who: "client", data: clientData });
              return;
            }
            clientDone = true;
            if (serverResult) resolveRace({ who: "none", result: serverResult });
          });
          void serverPromise.then((result) => {
            serverResult = result;
            if (result.ok && result.data?.audio) {
              resolveRace({ who: "server", result });
              return;
            }
            if (clientDone) resolveRace({ who: "none", result });
          });
        });
        racePendingRef.current = false;
        if (token !== loadTokenRef.current) {
          ctl.abort();
          return;
        }
        if (outcome.who === "client") {
          ctl.abort(); // The server chain lost the race; stop paying for it.
          const clientData = outcome.data;
          sessionResolveCache.set(track.id, { at: Date.now(), data: clientData, fromClient: true });
          clientTrackRef.current = { trackId: track.id, retries: 0 };
          if (bgRetryRef.current.timer !== null) {
            window.clearTimeout(bgRetryRef.current.timer);
            bgRetryRef.current.timer = null;
          }
          bgRetryRef.current.attempts = 0;
          setMeta(clientData);
          setDuration(clientData.duration);
          void fetchLyrics(token, clientData.title, clientData.author, clientData.duration);
          // The embed started first and is the audible source: hand over seamlessly at
          // its live position instead of stopping it and restarting the stream at 0.
          if (embedStartedRef.current === track.id && stateRef.current.embedActive) {
            beginEmbedHandover(track.id, clientData, startAt, autoplay);
          } else {
            startAudio(clientData, startAt, autoplay);
          }
          prefetchUpNext();
          return;
        }
        server = outcome.result;
        if (outcome.who === "server" && server.data) {
          sessionResolveCache.set(track.id, { at: Date.now(), data: server.data, fromClient: false });
        }
      } else {
        server = await fetchPlayerData(track.id);
        if (token !== loadTokenRef.current) return;
        if (server.ok && server.data?.audio) {
          sessionResolveCache.set(track.id, { at: Date.now(), data: server.data, fromClient: false });
        }
      }

      const data = server?.data ?? null;
      if (server?.ok && data?.audio) {
        if (bgRetryRef.current.timer !== null) {
          window.clearTimeout(bgRetryRef.current.timer);
          bgRetryRef.current.timer = null;
        }
        bgRetryRef.current.attempts = 0;
        setMeta(data);
        setDuration(data.duration);
        void fetchLyrics(token, data.title, data.author, data.duration);
        if (stateRef.current.mode === "video" && data.hls && !hidden) {
          // The embed may be running (embed-first); the video element retiring it on
          // "playing" keeps this switch seamless too.
          const started = await startVideo(data, startAt, autoplay);
          if (token !== loadTokenRef.current) return;
          if (!started) startAudio(data, startAt, autoplay);
        } else if (embedStartedRef.current === track.id && stateRef.current.embedActive) {
          // The embed started first and is the audible source: hand over seamlessly at
          // its live position instead of stopping it and restarting the stream at 0.
          beginEmbedHandover(track.id, data, startAt, autoplay);
        } else {
          startAudio(data, startAt, autoplay);
        }
        prefetchUpNext();
        return;
      }
      if (!server || server.status === null || server.status >= 500) {
        // The relay could not resolve this track: fall back to YouTube's embed so the song still
        // plays in the foreground, and keep retrying the relay — the embed can never play in the
        // background, so any later answer is worth taking (see scheduleRelayRetry).
        void fetchLyrics(token, track.title, track.author, 0);
        if (!hidden && embedStartedRef.current === track.id) {
          // Embed-first already started this embed, in the tap, while the race was running.
          if (embedEarlyErrorRef.current) {
            // …and it already failed (e.g. embedding refused for this video). NOW it is
            // the track's verdict — every audio route failed too — so surface it
            // instead of leaving a spinner or a dead embed on screen.
            const message = embedEarlyErrorRef.current;
            destroyEmbed();
            switchingRef.current = false;
            setLoading(false);
            setPlaying(false);
            setError(message);
            return;
          }
          // Still loading or already playing: it is in charge; the relay retry armed
          // at the embed-first start keeps trying to hand over to a background-safe stream.
          return;
        }
        if (!hidden) startEmbed(track.id, startAt, autoplay);
        scheduleRelayRetry(token, track, 0);
        if (hidden) {
          // No gesture and no visible page: the embed cannot start either. Retry the resolve a
          // few times in the background — a transient relay failure must not stall the queue —
          // and if it still fails, the foreground retry picks this track up when the app reopens.
          resumeOnVisibleRef.current = true;
          switchingRef.current = false;
          setLoading(false);
          const bg = bgRetryRef.current;
          if (bg.trackId !== track.id) {
            bg.trackId = track.id;
            bg.attempts = 0;
          }
          if (bg.attempts < 3 && bg.timer === null) {
            bg.attempts += 1;
            bg.timer = window.setTimeout(() => {
              bg.timer = null;
              if (document.visibilityState === "hidden" && stateRef.current.current?.id === track.id && !stateRef.current.playing) {
                void loadTrack(track, true, 0);
              }
            }, 5000 * bg.attempts);
          }
        }
        return;
      }
      destroyEmbed();
      switchingRef.current = false;
      setLoading(false);
      setPlaying(false);
      setError(data?.error ?? "This track could not be loaded.");
    },
    [addRecent, beginEmbedHandover, destroyEmbed, destroyHls, ensureContinuationFor, fetchLyrics, insertSimilarsFor, scheduleRelayRetry, startAudio, startEmbed, startVideo, stopRelayRetry, prefetchUpNext],
  );

  // MARK: navigation actions

  const pickNextIndex = useCallback((step: 1 | -1): number => {
    const { queue: q, current: c, shuffle: sh } = stateRef.current;
    if (q.length === 0) return -1;
    const index = c ? q.findIndex((t) => t.id === c.id) : -1;
    if (sh && q.length > 1) {
      let candidate = index;
      while (candidate === index) candidate = Math.floor(Math.random() * q.length);
      return candidate;
    }
    if (index < 0) return 0;
    return (index + step + q.length) % q.length;
  }, []);

  const next = useCallback(() => {
    const idx = pickNextIndex(1);
    const q = stateRef.current.queue;
    if (idx < 0) return;
    void loadTrack(q[idx], true);
  }, [loadTrack, pickNextIndex]);

  const nextRef = useRef(next);
  nextRef.current = next;

  const prev = useCallback(() => {
    const { queue: q, current: c, time: t, mode: m } = stateRef.current;
    const active = m === "audio" ? audioRef.current : videoRef.current;
    if (t > 4) {
      if (stateRef.current.embedActive && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(0, true);
        setTime(0);
        return;
      }
      if (active) {
        active.currentTime = 0;
        return;
      }
    }
    const index = c ? q.findIndex((x) => x.id === c.id) : -1;
    if (index < 0 || q.length === 0) return;
    if (active) active.currentTime = 0;
    const idx = (index - 1 + q.length) % q.length;
    void loadTrack(q[idx], true);
  }, [loadTrack]);

  const playQueue = useCallback(
    (tracks: Track[], startIndex = 0) => {
      if (tracks.length === 0) return;
      const index = Math.max(0, Math.min(startIndex, tracks.length - 1));
      radioForRef.current = null; // A fresh queue re-arms the continuation for its own last tracks.
      insertedForRef.current = new Set();
      setQueue(tracks);
      stateRef.current.queue = tracks;
      void loadTrack(tracks[index], true);
    },
    [loadTrack],
  );

  const toggle = useCallback(() => {
    if (stateRef.current.embedActive) {
      const player = ytPlayerRef.current;
      if (!player) return;
      if (stateRef.current.error) {
        const track = stateRef.current.current;
        if (track) void loadTrack(track, true);
        return;
      }
      if (stateRef.current.playing) player.pauseVideo();
      else player.playVideo();
      return;
    }
    const active = sourceRef.current === "video" ? videoRef.current : audioRef.current;
    if (!active) return;
    if (stateRef.current.current && !stateRef.current.meta) return; // still resolving
    if (stateRef.current.playing) {
      active.pause();
    } else {
      if (stateRef.current.error) {
        // A deferred play that the browser blocked (iOS) is allowed once it runs inside the tap.
        if (active.src) {
          void active
            .play()
            .then(() => setError(null))
            .catch(() => {
              const track = stateRef.current.current;
              if (track) void loadTrack(track, true);
            });
          return;
        }
        const track = stateRef.current.current;
        if (track) void loadTrack(track, true);
        return;
      }
      void active.play().catch(() => {
        setError("Playback could not start. Tap retry.");
      });
    }
  }, [loadTrack]);

  const seek = useCallback((seconds: number) => {
    if (stateRef.current.embedActive) {
      const player = ytPlayerRef.current;
      if (!player) return;
      const total = stateRef.current.duration > 0 ? stateRef.current.duration : player.getDuration();
      if (!Number.isFinite(total) || total <= 0) return;
      const target = Math.max(0, Math.min(seconds, total - 0.25));
      try {
        player.seekTo(target, true);
        setTime(target);
      } catch {
        // Player not ready to seek yet.
      }
      return;
    }
    const { duration: dur, mode: m } = stateRef.current;
    const active = m === "video" && videoRef.current ? videoRef.current : audioRef.current;
    if (!active) return;
    const limit = dur > 0 ? dur : active.duration;
    if (!Number.isFinite(limit) || limit <= 0) return;
    const target = Math.max(0, Math.min(seconds, limit - 0.25));
    try {
      active.currentTime = target;
      setTime(target);
    } catch {
      // Element not seekable yet.
    }
  }, []);

  const setMode = useCallback(
    (nextMode: Mode) => {
      setModeState(nextMode);
      writeList(MODE_KEY, nextMode);
      if (stateRef.current.embedActive) {
        // The embed always shows video, so switching modes only updates the preference — except that
        // asking for Audio is a chance to move playback onto the relay element, which keeps playing
        // in the background where iOS would suspend the embed.
        stateRef.current.mode = nextMode;
        if (nextMode === "audio") {
          const track = stateRef.current.current;
          if (track) void attemptRelayHandover(loadTokenRef.current, track);
        }
        return;
      }
      const data = stateRef.current.meta;
      const activeMode = sourceRef.current;
      const audio = audioRef.current;
      const video = videoRef.current;
      if (!data || !stateRef.current.current) {
        stateRef.current.mode = nextMode;
        return;
      }
      if (nextMode === activeMode) {
        stateRef.current.mode = nextMode;
        return;
      }
      const wasPlaying = stateRef.current.playing || stateRef.current.loading;
      const at = activeMode === "video" ? (video?.currentTime ?? 0) : (audio?.currentTime ?? 0);
      stateRef.current.mode = nextMode;
      if (nextMode === "video") {
        if (!data.hls) {
          // No HLS variant for this video: stay in audio-only playback.
          setError("This one has no video stream. Playing audio only.");
          sourceRef.current = "audio";
          return;
        }
        switchingRef.current = true;
        audio?.pause();
        setError(null);
        setPlaying(false);
        setDuration(data.duration);
        setTime(at);
        setLoading(true);
        void startVideo(data, at, wasPlaying).then((started) => {
          if (!started) {
            setLoading(false);
            startAudio(data, at, wasPlaying);
          }
        });
      } else {
        switchingRef.current = true;
        setError(null);
        setPlaying(false);
        setDuration(data.duration);
        setTime(at);
        setLoading(true);
        startAudio(data, at, wasPlaying);
      }
    },
    [attemptRelayHandover, startAudio, startVideo],
  );

  const retry = useCallback(() => {
    const track = stateRef.current.current;
    if (track) void loadTrack(track, true, 0);
  }, [loadTrack]);

  const toggleAutoplay = useCallback(() => {
    setAutoplay((prev) => {
      const nextValue = !prev;
      try {
        window.localStorage.setItem(AUTOPLAY_KEY, nextValue ? "1" : "0");
      } catch {
        // The in-memory choice still applies for this session.
      }
      return nextValue;
    });
  }, []);

  const toggleLike = useCallback((track: Track) => {
    setLiked((prev) => {
      const next = prev.some((t) => t.id === track.id) ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
      writeList(LIKED_KEY, next);
      return next;
    });
  }, []);

  // MARK: media element wiring

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    // Safari's "playback" session keeps audio running when the screen locks and ignores the silent switch.
    try {
      const audioSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (audioSession) audioSession.type = "playback";
    } catch {
      // Older browsers have no audio session API; media elements still play in the foreground.
    }

    const storedMode = (() => {
      try {
        return window.localStorage.getItem(MODE_KEY) ?? window.localStorage.getItem(`${LEGACY_PREFIX}mode.v1`);
      } catch {
        return null;
      }
    })();
    if (storedMode === "video" || storedMode === "audio") {
      setModeState(storedMode);
      stateRef.current.mode = storedMode;
    }

    const audioActive = () => sourceRef.current === "audio" && loadTokenRef.current > 0;
    // The silent unlock clip is not the track; ignore every event it fires.
    const isUnlockClip = () => audio.src.startsWith("data:");

    const onLoadedMetadata = () => {
      if (!audioActive() || isUnlockClip()) return;
      const at = resumeAtRef.current;
      if (at > 0 && Number.isFinite(audio.duration) && at < audio.duration) {
        try {
          audio.currentTime = at;
        } catch {
          // ignore
        }
      }
      // WebKit reports double duration for YouTube's AAC stream, so trust the player API's value when present.
      const known = stateRef.current.meta?.duration ?? 0;
      if (known > 0) setDuration(known);
      else if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onPlaying = () => {
      if (loadTokenRef.current === 0 || isUnlockClip()) return;
      if (sourceRef.current === "audio") {
        switchingRef.current = false;
        resumeAtRef.current = 0;
        setLoading(false);
        setPlaying(true);
        setError(null);
        // The relay is now the audible source; retire the YouTube embed that was opened on the tap.
        if (stateRef.current.embedActive) {
          // Seamless handover landing: land the stream where the embed has actually
          // reached. The embed's LIVE position is the ground truth; the captured
          // position + load time is only credited when the embed was truly audible
          // (a buffering embed has played nothing, and seeking by its load time
          // would skip seconds the listener never heard). No restart, no skip.
          const h = handoverPosRef.current;
          if (h && stateRef.current.current?.id === h.trackId) {
            let target = h.pos;
            let live = Number.NaN;
            try {
              const player = ytPlayerRef.current;
              if (player && ytReadyRef.current) live = player.getCurrentTime();
            } catch {
              // Embed already gone; the captured position stands.
            }
            if (Number.isFinite(live) && live > 0) target = live;
            else if (embedAudibleRef.current) target = h.pos + (performance.now() - h.at) / 1000;
            try {
              if (Number.isFinite(audio.duration) && target > 0 && target < audio.duration && target - audio.currentTime > 0.3) {
                audio.currentTime = target;
              }
            } catch {
              // Not seekable yet; the captured start position is already close.
            }
            (window as unknown as { __liltraLastHandover?: unknown }).__liltraLastHandover = {
              trackId: h.trackId,
              from: Math.round(h.pos * 10) / 10,
              to: Math.round(audio.currentTime * 10) / 10,
              at: Date.now(),
            };
          }
          handoverPosRef.current = null;
          destroyEmbed();
        }
      }
    };
    const onPause = () => {
      if (sourceRef.current !== "audio" || switchingRef.current || isUnlockClip()) return;
      setPlaying(false);
    };
    const onTimeUpdate = () => {
      if (sourceRef.current !== "audio" || switchingRef.current || isUnlockClip()) return;
      setTime(audio.currentTime);
    };
    const onEnded = () => {
      if (sourceRef.current !== "audio" || isUnlockClip()) return;
      handleEnded();
    };
    const onError = () => {
      if (sourceRef.current !== "audio" || loadTokenRef.current === 0 || isUnlockClip()) return;
      if (stateRef.current.embedActive && ytPlayerRef.current) {
        switchingRef.current = false;
        try {
          ytPlayerRef.current.playVideo();
        } catch {
          // fall through to the visible error below
        }
        setLoading(false);
        setPlaying(true);
        return;
      }
      if (switchingRef.current) return;
      // POISONED-ENTRY DEFENCE: whatever URL just errored is dead — evict it
      // from BOTH caches before any recovery runs, so neither the recovery nor
      // the next tap can be handed the same dead URL again. Without this, a
      // stale cached entry (e.g. written by an older build) failed every tap
      // identically for the cache's whole TTL.
      const failedId = stateRef.current.current?.id;
      if (failedId) {
        sessionResolveCache.delete(failedId);
        evictCachedResolve(failedId);
      }
      // A phone-resolved stream gets its recovery first: re-resolve once on the phone, then the
      // server chain — only if both fail does the listener see the error below.
      const clientRec = clientTrackRef.current;
      if (clientRec && !clientRec.recovering && stateRef.current.current && clientRec.trackId === stateRef.current.current.id && clientRecoveryRef.current) {
        clientRec.recovering = true;
        setLoading(true);
        void clientRecoveryRef.current(loadTokenRef.current).then((recovered) => {
          if (clientTrackRef.current === clientRec) clientRec.recovering = false;
          if (recovered) return;
          setLoading(false);
          setPlaying(false);
          setError("Audio playback failed. Tap retry.");
        });
        return;
      }
      setLoading(false);
      setPlaying(false);
      setError("Audio playback failed. Tap retry.");
    };
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);

    setLiked(readList(LIKED_KEY));
    setRecent(readList(RECENT_KEY));
    // Warm the Invidious instance list now so the first tap never pays for it.
    warmClientInvidious();
    try {
      if (window.localStorage.getItem(AUTOPLAY_KEY) === "0") setAutoplay(false);
    } catch {
      // Autoplay simply stays on for this session.
    }

    // The embed is the FIRST audible source on an uncached tap, on every device, so the
    // IFrame API script is loaded and the single reusable player is built at app mount —
    // never at first tap. The player is then kept alive for the whole session: track
    // switches reuse it via loadVideoById and leaving a track only stops it (see
    // destroyEmbed), so no tap ever pays for API load or player construction.
    ensureEmbedPlayer();

    // Unlock the audio element on the very first tap anywhere, so a deferred play() (relay
    // answering after the tap, or a background queue advance) is allowed by iOS from then on.
    const unlockOnTap = () => unlockAudio(audio);
    window.addEventListener("pointerdown", unlockOnTap, { once: true });

    return () => {
      window.removeEventListener("pointerdown", unlockOnTap);
      audio.pause();
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Video element listeners attach once it is mounted.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const videoActive = () => sourceRef.current === "video";

    const onPlaying = () => {
      if (!videoActive() || loadTokenRef.current === 0) return;
      switchingRef.current = false;
      resumeAtRef.current = 0;
      setLoading(false);
      setPlaying(true);
      setError(null);
      if (stateRef.current.embedActive) {
        handoverPosRef.current = null;
        destroyEmbed();
      }
    };
    const onPause = () => {
      if (!videoActive() || switchingRef.current) return;
      setPlaying(false);
    };
    const onTimeUpdate = () => {
      if (!videoActive() || switchingRef.current) return;
      setTime(video.currentTime);
    };
    const onEnded = () => {
      if (!videoActive()) return;
      handleEnded();
    };
    const onError = () => {
      if (!videoActive() || switchingRef.current || loadTokenRef.current === 0) return;
      setLoading(false);
      setPlaying(false);
      setError("Video playback failed. Switch back to audio or tap retry.");
    };
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);
    return () => {
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // handleEnded is read through a ref so the media listeners always see the latest queue/repeat state.
  const endedRef = useRef<() => void>(() => {});
  function handleEnded(): void {
    endedRef.current();
  }
  endedRef.current = () => {
    const { queue: q, current: c, repeat: rep, shuffle: sh } = stateRef.current;
    // Queue exhausted: fetch a similar-songs continuation and keep playing, radio-style.
    // Returns false when autoplay is off, leaving the caller to stop as before.
    const continueWithRadio = (): boolean => {
      if (!stateRef.current.autoplay || !c) return false;
      if (radioBusyRef.current) {
        // The prefetch is still in flight; give it a moment, then advance if it landed.
        window.setTimeout(() => {
          const qNow = stateRef.current.queue;
          const cNow = stateRef.current.current;
          const iNow = cNow ? qNow.findIndex((t) => t.id === cNow.id) : -1;
          if (iNow >= 0 && iNow < qNow.length - 1) nextRef.current();
          else setPlaying(false);
        }, 1500);
        return true;
      }
      void fetchContinuation(c.id).then((added) => {
        if (added > 0) nextRef.current();
        else setPlaying(false);
      });
      return true;
    };
    if (stateRef.current.embedActive) {
      const player = ytPlayerRef.current;
      if (rep && player) {
        player.seekTo(0, true);
        player.playVideo();
        return;
      }
      const index = c ? q.findIndex((t) => t.id === c.id) : -1;
      if (q.length <= 1 || (!sh && index === q.length - 1)) {
        if (continueWithRadio()) return;
        setPlaying(false);
        return;
      }
      nextRef.current();
      return;
    }
    const active = sourceRef.current === "video" ? videoRef.current : audioRef.current;
    if (rep && active) {
      active.currentTime = 0;
      void active.play().catch(() => setError("Playback could not restart. Tap retry."));
      return;
    }
    if (q.length <= 1) {
      if (continueWithRadio()) return;
      setPlaying(false);
      return;
    }
    const index = c ? q.findIndex((t) => t.id === c.id) : -1;
    if (!sh && index === q.length - 1) {
      if (continueWithRadio()) return;
      setPlaying(false);
      return;
    }
    nextRef.current();
  };

  // The embed player lives as long as the provider; leaving the page tears the iframe down.
  useEffect(() => {
    return () => {
      stopEmbedTimers();
      stopRelayRetry();
      const player = ytPlayerRef.current;
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
      try {
        player?.destroy();
      } catch {
        // Already gone with the page.
      }
    };
  }, [stopEmbedTimers, stopRelayRetry]);

  useEffect(() => {
    handleEndedRef.current = handleEnded;
  }, [handleEnded]);

  // Lock-screen / OS media controls.
  useEffect(() => {
    const shown = meta ?? current;
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !shown) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: cleanTitle(shown.title),
      artist: cleanAuthor(shown.author),
      album: embedActive ? "Liltra · YouTube" : mode === "video" ? "Liltra · Video" : "Liltra · Audio",
      artwork: [{ src: shown.thumbnail, sizes: "512x512", type: "image/jpeg" }],
    });
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler | null]> = [
      ["play", () => toggle()],
      ["pause", () => toggle()],
      ["stop", () => toggle()],
      ["previoustrack", () => prev()],
      ["nexttrack", () => next()],
      ["seekto", (details) => { if (typeof details.seekTime === "number") seek(details.seekTime); }],
      ["seekbackward", () => seek(stateRef.current.time - 10)],
      ["seekforward", () => seek(stateRef.current.time + 10)],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Action not supported on this browser.
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null);
        } catch {
          // ignore
        }
      }
    };
  }, [meta, current, embedActive, mode, toggle, prev, next, seek]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    const dur = duration;
    if (dur > 0 && Number.isFinite(dur) && !(meta?.isLive ?? false)) {
      try {
        navigator.mediaSession.setPositionState({ duration: dur, playbackRate: 1, position: Math.max(0, Math.min(time, dur)) });
      } catch {
        // ignore
      }
    }
  }, [playing, time, duration, meta]);

  // Background handover: a <video> element stops with the screen locked, an <audio> element does not.
  // When the page hides mid-video, drop to the audio stream at the same position; when it comes back
  // and the listener still wants video, pick the picture back up where the audio has reached.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (stateRef.current.embedActive || sourceRef.current !== "video" || !stateRef.current.playing) return;
        const data = stateRef.current.meta;
        const video = videoRef.current;
        if (data?.audio && video) {
          bgDroppedRef.current = true;
          startAudio(data, video.currentTime, true);
        }
        return;
      }
      // Back in the foreground: pick up anything a background advance could not start.
      if (resumeOnVisibleRef.current) {
        resumeOnVisibleRef.current = false;
        const audio = audioRef.current;
        if (!stateRef.current.embedActive && audio && audio.src && !audio.src.startsWith("data:")) {
          void audio.play().catch(() => {
            // Still refused; the visible error state and the play button take it from here.
          });
        } else if (!stateRef.current.embedActive) {
          const track = stateRef.current.current;
          if (track) void loadTrack(track, true, stateRef.current.time);
        }
      }
      if (bgDroppedRef.current) {
        bgDroppedRef.current = false;
        const data = stateRef.current.meta;
        const audio = audioRef.current;
        if (stateRef.current.mode === "video" && data?.hls && audio) {
          void startVideo(data, audio.currentTime, stateRef.current.playing);
        }
      }
      // Foreground again with the embed still in charge: give the relay another chance to take over.
      if (stateRef.current.embedActive) {
        const track = stateRef.current.current;
        if (track) void attemptRelayHandover(loadTokenRef.current, track);
      }
    };
    // pageshow covers the bfcache restore path, where visibilitychange may not fire on iOS.
    const onPageShow = () => {
      if (document.visibilityState !== "visible") return;
      onVisibility();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [attemptRelayHandover, loadTrack, startAudio, startVideo]);

  const actions = useMemo<PlayerActions>(
    () => ({
      playQueue,
      toggle,
      next,
      prev,
      seek,
      setMode,
      setExpanded,
      toggleShuffle: () => setShuffle((v) => !v),
      toggleRepeat: () => setRepeat((v) => !v),
      toggleAutoplay,
      toggleLike,
      retry,
    }),
    [playQueue, toggle, next, prev, seek, setMode, toggleAutoplay, toggleLike, retry],
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      current,
      meta,
      queue,
      mode,
      playing,
      loading,
      error,
      time,
      duration: duration > 0 ? duration : (meta?.duration ?? 0),
      expanded,
      shuffle,
      repeat,
      autoplay,
      liked,
      recent,
      // Only Video mode shows the picture; in Audio mode the embed keeps playing, hidden behind the artwork.
      videoShowing: ((videoShowing || embedActive) && mode === "video"),
      embedActive,
      embedHostRef,
      lyrics,
      hlsAvailable: Boolean(meta?.hls),
      videoRef,
      actions,
    }),
    [current, meta, queue, mode, playing, loading, error, time, duration, expanded, shuffle, repeat, autoplay, liked, recent, videoShowing, embedActive, lyrics, actions],
  );

  return (
    <PlayerContext.Provider value={value}>
      {/* Kept rendered (not display:none): iOS keeps background audio and lock-screen controls alive for attached media elements. */}
      <audio ref={audioRef} className="media-engine" preload="auto" />
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used inside PlayerProvider");
  return ctx;
}
