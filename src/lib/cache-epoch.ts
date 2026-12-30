/**
 * Cache epoch purge — the force-clear for stored playback state (30 Dec).
 *
 * Why this exists: the client resolve cache and the instance list live in
 * localStorage and survive every deploy. Entries written by older builds can
 * be poisoned for the new code — dead or IP-bound stream URLs the new
 * synchronous tap path trusts instantly and fails on, instance lists pointing
 * at retired hosts, shapes the new parser reads differently. A fresh-profile
 * test never sees any of this; a real phone carries it all.
 *
 * The deal: CACHE_EPOCH is bumped whenever stored playback data must die.
 * On load, if the stored epoch differs — or a stored entry fails to parse —
 * ONLY the playback/resolve keys are removed:
 *   - "liltra.resolve.v1"   (cached stream URLs)
 *   - "liltra.instances.v1" (cached Invidious instance list)
 * User data is NOT playback data and is never touched here: likes
 * ("liltra.liked.v1"), listening history ("liltra.recent.v1"), mode,
 * autoplay and For-You rotation all stay exactly as the user left them.
 * The in-memory session resolve cache needs no purge: it dies with the page,
 * and the service-worker force reload guarantees a fresh page.
 */

export const CACHE_EPOCH = 2;
const EPOCH_KEY = "liltra.cache-epoch";
const PLAYBACK_KEYS = ["liltra.resolve.v1", "liltra.instances.v1"] as const;

let ran = false;

/** Run once per page load, before any resolve-cache read. Returns true if it purged. */
export function runCacheEpochPurge(): boolean {
  if (ran || typeof window === "undefined") return false;
  ran = true;
  try {
    let purge = window.localStorage.getItem(EPOCH_KEY) !== String(CACHE_EPOCH);
    if (!purge) {
      // Same epoch, but a corrupt entry is just as poisoned as a stale one.
      for (const key of PLAYBACK_KEYS) {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        try {
          JSON.parse(raw);
        } catch {
          purge = true;
          break;
        }
      }
    }
    if (purge) {
      for (const key of PLAYBACK_KEYS) window.localStorage.removeItem(key);
      console.info("[liltra] cache epoch purge: cleared stored playback/resolve state");
    }
    window.localStorage.setItem(EPOCH_KEY, String(CACHE_EPOCH));
    return purge;
  } catch {
    // Storage unavailable (private mode, quota): caches degrade to in-memory,
    // playback never depends on this succeeding.
    return false;
  }
}
