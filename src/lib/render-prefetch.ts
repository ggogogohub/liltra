import { getCachedClientResolve, resolveClientInvidious, warmStream } from "./client-invidious";

/**
 * Resolve-on-render — the binding fix (30 Dec).
 *
 * Playback used to be bound to the TAP: a cold track only started resolving
 * after the listener tapped it, so the tap paid the whole fetch chain and
 * "touch and play" was impossible no matter how fast the chain got. Spotify
 * feels instant because the stream is bound to the TRACK, long before the
 * tap. So: every track a list renders (home shelves, search results, library)
 * starts resolving here, in the background, prioritised by what is actually
 * on screen. By the time a tap lands, the URL is in the resolve cache and
 * the tap path is just src + play() in the tap's own task.
 *
 * Rules that keep this polite:
 * - Concurrency 2, visible cards first, then list order.
 * - Non-visible work is scheduled on idle time where the browser offers it.
 * - Byte warming (head of the stream into the HTTP cache) only for tracks
 *   that were seen on screen, and warmStream caps itself.
 * - Everything dedupes through the resolve cache / in-flight map in
 *   client-invidious, so a tap on a track whose prefetch is mid-flight
 *   shares that one request instead of starting a second.
 */

interface Job {
  id: string;
  visible: boolean;
  seq: number;
}

const CONCURRENCY = 2;
const queued = new Map<string, Job>();
let seqCounter = 0;
let activeCount = 0;
let pumpScheduled = false;

function schedulePump(immediate: boolean): void {
  if (pumpScheduled) return;
  pumpScheduled = true;
  const run = () => {
    pumpScheduled = false;
    pump();
  };
  if (immediate) {
    window.setTimeout(run, 0);
  } else if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => run(), { timeout: 1500 });
  } else {
    window.setTimeout(run, 300);
  }
}

function pump(): void {
  while (activeCount < CONCURRENCY && queued.size > 0) {
    let best: Job | null = null;
    for (const job of queued.values()) {
      if (!best || (job.visible && !best.visible) || (job.visible === best.visible && job.seq < best.seq)) {
        best = job;
      }
    }
    if (!best) return;
    queued.delete(best.id);
    const job = best;
    activeCount += 1;
    void resolveClientInvidious(job.id)
      .then((data) => {
        if (data?.audio && job.visible) warmStream(data.audio.url);
      })
      .catch(() => {
        // Prefetch failure is invisible; the tap runs the normal chain.
      })
      .finally(() => {
        activeCount -= 1;
        pump();
      });
  }
}

/**
 * Offer a rendered track to the prefetcher. `visible` boosts it ahead of the
 * off-screen queue and, once resolved, gets its first bytes warmed.
 */
export function enqueueRenderPrefetch(videoId: string, opts?: { visible?: boolean }): void {
  if (!videoId || typeof window === "undefined") return;
  const visible = opts?.visible === true;
  const cached = getCachedClientResolve(videoId);
  if (cached?.audio) {
    if (visible) warmStream(cached.audio.url);
    return;
  }
  const existing = queued.get(videoId);
  if (existing) {
    if (visible && !existing.visible) {
      existing.visible = true;
      schedulePump(true);
    }
    return;
  }
  queued.set(videoId, { id: videoId, visible, seq: seqCounter++ });
  schedulePump(visible);
}

// MARK: visibility

let observer: IntersectionObserver | null = null;

function getObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.prefetchId;
          if (id) enqueueRenderPrefetch(id, { visible: true });
        }
      },
      // Near the viewport counts: a card 200px away is a likely next tap.
      { rootMargin: "200px" },
    );
  }
  return observer;
}

/**
 * Bind a rendered card/row to the prefetcher: the track is enqueued in list
 * order immediately, and boosted + byte-warmed when it scrolls into view.
 * Returns the cleanup for the component's effect.
 */
export function observeForPrefetch(el: Element, videoId: string): () => void {
  enqueueRenderPrefetch(videoId);
  const io = getObserver();
  if (!io) {
    enqueueRenderPrefetch(videoId, { visible: true });
    return () => {};
  }
  (el as HTMLElement).dataset.prefetchId = videoId;
  io.observe(el);
  return () => {
    io.unobserve(el);
  };
}
