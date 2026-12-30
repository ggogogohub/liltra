import { resolveViaInvidious } from "./invidious";
import { resolvePlayer, type ResolvedPlayer } from "./innertube";

/**
 * The resolve chain every playback route uses:
 * 1. Invidious — its instances fetch from addresses YouTube does not bot-gate.
 * 2. The direct InnerTube walk — fallback when every Invidious candidate fails.
 * The YouTube embed stays the player's own last resort when this throws.
 */
export async function resolveTrack(videoId: string): Promise<ResolvedPlayer> {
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
