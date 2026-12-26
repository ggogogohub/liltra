import type { LyricLine } from "./types";

const QUALIFIER =
  /official|lyric|audio|video|visuali[sz]er|hd|hq|4k|8k|remaster|explicit|clean|color\s*coded|\bmv\b|m\/v|1080p|720p|full\s+song|with\s+lyrics/i;
const FEATURING = /^\s*(feat\.?|ft\.?|featuring|with)\b/i;

function isQualifier(text: string): boolean {
  return !FEATURING.test(text) && QUALIFIER.test(text);
}

/** Strips "(Official Video)", "[4K Remaster]" and trailing "- Lyrics" style qualifiers. */
export function cleanTitle(raw: string): string {
  let t = raw;
  t = t.replace(/\s*(\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\})/g, (whole) =>
    isQualifier(whole.slice(1, -1)) ? "" : whole,
  );
  t = t.replace(
    /\s+[-–—|]\s+(official|lyric|audio|video|hd|hq|4k|mv|music video|visuali[sz]er|remaster).*$/i,
    "",
  );
  t = t.replace(/\s+/g, " ").trim();
  return t || raw.trim();
}

export function cleanAuthor(author: string): string {
  return author
    .replace(/\s*-\s*Topic\s*$/i, "")
    .replace(/\s*VEVO\s*$/i, "")
    .trim();
}

/** Best-effort split of a YouTube title/author pair into (track, artist) for lyric lookup. */
export function splitTrack(title: string, author: string): { track: string; artist: string } {
  if (/-\s*Topic\s*$/i.test(author)) {
    return { track: cleanTitle(title), artist: cleanAuthor(author) };
  }
  const dash = title.match(/^(.{2,80}?)\s+[-–—]\s+(.{2,})$/);
  if (dash) {
    const left = dash[1].trim();
    const right = cleanTitle(dash[2]);
    if (right && left.toLowerCase() !== right.toLowerCase()) {
      return { track: right, artist: cleanAuthor(left).slice(0, 80) };
    }
  }
  return { track: cleanTitle(title), artist: cleanAuthor(author) };
}

/** Heuristic used by the "Songs" filter: music uploads look like Topic/VEVO channels or tagged titles. */
export function looksLikeSong(title: string, author: string): boolean {
  if (/-\s*Topic\s*$/i.test(author)) return true;
  if (/VEVO$/i.test(author.trim())) return true;
  return /\b(official\s+(music\s+)?(video|audio)|lyric[s]?\s+video|lyrics?|audio|visuali[sz]er|remaster(ed)?|feat\.?|ft\.?|m\/v)\b/i.test(
    title,
  );
}

/** Parses LRC text ("[mm:ss.xx] line", several timestamps allowed per line) into sorted lines. */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = Array.from(raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g));
    if (stamps.length === 0) continue;
    const text = raw
      .replace(/\[[^\]]*\]/g, "")
      .replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "")
      .trim();
    if (!text) continue;
    for (const m of stamps) {
      const fraction = m[3] ? parseInt(m[3].padEnd(3, "0").slice(0, 3), 10) / 1000 : 0;
      out.push({ time: parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + fraction, text });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}
