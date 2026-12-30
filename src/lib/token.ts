import { createHmac, timingSafeEqual } from "node:crypto";

export interface StreamPayload {
  /** Upstream googlevideo URL. */
  u: string;
  /** "a" = audio-only MP4, "h" = HLS manifest/segment. */
  k: "a" | "h";
  /** Video id, kept so expired/blocked URLs can be re-resolved. */
  v: string;
  /** Set on the HLS master manifest token so a blocked master can be re-resolved. */
  m?: boolean;
  /** User-Agent of the InnerTube client that minted `u`; the relay fetches upstream with it. */
  g?: string;
  /**
   * Exact host allowed for `u` when it is not a googlevideo URL — Invidious manifests live on
   * the instance's own host. Safe because only this server can sign a token: an outside party
   * cannot mint a token naming a host of their choosing.
   */
  h?: string;
}

function secret(): string {
  // LILTRA_SECRET is the new name; ULTRA_SECRET keeps existing deployments signing without a flag day.
  const value = process.env.LILTRA_SECRET || process.env.ULTRA_SECRET;
  if (value && value.length >= 16) return value;
  if (process.env.NODE_ENV !== "production") return "liltra-local-dev-secret";
  throw new Error("LILTRA_SECRET is not configured");
}

function signature(body: string): string {
  return createHmac("sha256", secret()).update(body).digest("base64url");
}

/** Only googlevideo hosts may ever be fetched through the streaming routes. */
export function isAllowedUpstream(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".googlevideo.com");
  } catch {
    return false;
  }
}

/** Host a signed token may name as its one non-googlevideo upstream (Invidious instance host). */
export function hostAllowFor(url: string): string | undefined {
  if (isAllowedUpstream(url)) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.hostname : undefined;
  } catch {
    return undefined;
  }
}

function payloadUpstreamAllowed(parsed: StreamPayload): boolean {
  if (isAllowedUpstream(parsed.u)) return true;
  if (!parsed.h) return false;
  try {
    const url = new URL(parsed.u);
    return url.protocol === "https:" && url.hostname === parsed.h;
  } catch {
    return false;
  }
}

export function signPayload(payload: StreamPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${signature(body)}`;
}

export function verifyToken(token: string | null): StreamPayload | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const body = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), "base64url");
  const expected = Buffer.from(signature(body), "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as StreamPayload;
    if (!parsed || typeof parsed.u !== "string" || !payloadUpstreamAllowed(parsed)) return null;
    if (parsed.k !== "a" && parsed.k !== "h") return null;
    return parsed;
  } catch {
    return null;
  }
}
