import { NextResponse } from "next/server";

import { rankedInstances } from "@/lib/invidious";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hands the browser the current Invidious candidate list so playback can resolve
 * on the listener's own connection (see lib/client-invidious). Only the LIST is
 * served from here — this host is not the gated one — the track lookups themselves
 * go from the phone straight to the instance.
 */
export async function GET() {
  try {
    const instances = await rankedInstances();
    return NextResponse.json(
      { instances },
      { headers: { "Cache-Control": "public, max-age=600" } },
    );
  } catch {
    return NextResponse.json(
      { instances: ["https://yt.chocolatemoo53.com"] },
      { headers: { "Cache-Control": "public, max-age=60" } },
    );
  }
}
