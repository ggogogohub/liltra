import { resolveViaInvidious } from "./invidious";
import { resolvePlayer, type ResolvedPlayer } from "./innertube";

/**
 * The resolve chain every playback route uses:
 * 1. Invidious — its instances fetch from addresses YouTube does not bot-gate.
 * 2. The direct InnerTube walk — fallback when every Invidious candidate fails.
 * The YouTube embed stays the player's own last resort when this throws.
 *
 * Results are cached in memory for 20 minutes (minted stream URLs live for
 * hours) and concurrent resolves of the same track share one chain run, so a
 * repeated /api/player call — or a stream re-resolve seconds after the player
 * call — never pays the chain twice.
 */
const CACHE_TTL_MS = 20 * 60 * 1000;
/**
 * Hard deadline for one /api/player answer. Measured live 30 Dec: a gated
 * track's chain took 32s to fail (sequential relay retries + the InnerTube
 * walk), and the player held its embed fallback hostage for the whole chain —
 * a 28s spinner, then an embed too far from the tap to autoplay. The chain
 * itself keeps running in the background past the deadline and still lands
 * in the cache when it eventually answers, so nothing is wasted; the caller
 * just stops waiting and engages its next route.
 */
const RESOLVE_DEADLINE_MS = 14000;
const cache = new Map<string, { at: number; value: ResolvedPlayer }>();
const inflight = new Map<string, Promise<ResolvedPlayer>>();

async function resolveTrackUncached(videoId: string): Promise<ResolvedPlayer> {
  const viaInvidious = await resolveViaInvidious(videoId).catch((error: unknown) => {
    console.warn(`[resolve] ${videoId}: invidious chain error: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  if (viaInvidious && (viaInvidious.audioUrl || viaInvidious.hlsUrl)) {
    console.info(`[resolve] ${videoId}: ${viaInvidious.source ?? "invidious"}`);
    return viaInvidious;
  }
  const viaInnerTube = await resolvePlayer(videoId);
  console.info(`[resolve] ${videoId}: ${viaInnerTube.source ?? "innertube"}`);
  return viaInnerTube;
}

export async function resolveTrack(videoId: string): Promise<ResolvedPlayer> {
  const hit = cache.get(videoId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  const existing = inflight.get(videoId);
  if (existing) return existing;
  const promise = resolveTrackUncached(videoId)
    .then((value) => {
      cache.set(videoId, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      if (inflight.get(videoId) === promise) inflight.delete(videoId);
    });
  inflight.set(videoId, promise);
  const deadline = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error("LOGIN_REQUIRED: resolve deadline exceeded")), RESOLVE_DEADLINE_MS);
  });
  // Promise.race keeps handlers on `promise`, so a late answer/rejection from
  // the chain is never unhandled — and a late answer still fills the cache.
  return Promise.race([promise, deadline]);
}
