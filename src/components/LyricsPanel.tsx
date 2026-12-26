"use client";

import { useEffect, useMemo, useRef } from "react";

import type { Lyrics } from "@/lib/types";

interface Props {
  lyrics: Lyrics | null;
  hasTrack: boolean;
  time: number;
  onSeek: (seconds: number) => void;
  action?: React.ReactNode;
}

function activeLineIndex(lines: { time: number }[], time: number): number {
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= time + 0.25) active = i;
    else break;
  }
  return active;
}

export function LyricsPanel({ lyrics, hasTrack, time, onSeek, action }: Props) {
  const viewRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const holdUntilRef = useRef(0);

  const synced = lyrics?.synced ?? null;
  const active = useMemo(() => (synced ? activeLineIndex(synced, time) : -1), [synced, time]);

  useEffect(() => {
    const view = viewRef.current;
    const line = active >= 0 ? lineRefs.current[active] : null;
    if (!view || !line || Date.now() < holdUntilRef.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    view.scrollTo({ top: line.offsetTop - view.clientHeight / 2 + line.clientHeight / 2, behavior: reduce ? "auto" : "smooth" });
  }, [active]);

  let body: React.ReactNode;
  if (!hasTrack) {
    body = <p className="lyrics-empty">Play a song and its lyrics appear here, line by line, as it plays.</p>;
  } else if (!lyrics) {
    body = <p className="lyrics-empty">Looking for lyrics…</p>;
  } else if (synced && synced.length > 0) {
    body = (
      <div
        className="lyrics-view"
        ref={viewRef}
        onWheel={() => {
          holdUntilRef.current = Date.now() + 5000;
        }}
        onTouchMove={() => {
          holdUntilRef.current = Date.now() + 5000;
        }}
      >
        {synced.map((line, i) => (
          <button
            key={`${line.time}-${i}`}
            ref={(el) => {
              lineRefs.current[i] = el;
            }}
            type="button"
            className="lrc-line"
            data-active={i === active}
            aria-current={i === active ? "true" : undefined}
            onClick={() => onSeek(line.time)}
          >
            {line.text || "…"}
          </button>
        ))}
      </div>
    );
  } else if (lyrics.plain) {
    body = <div className="lyrics-plain">{lyrics.plain}</div>;
  } else {
    body = <p className="lyrics-empty">No lyrics found for this one yet. The music still plays.</p>;
  }

  return (
    <section className="lyrics" aria-label="Lyrics">
      <div className="lyrics-head">
        <span className="lyrics-heading">
          <h2 className="lyrics-title">Lyrics</h2>
          {lyrics?.source ? <span className="lyrics-credit">via {lyrics.source}</span> : null}
        </span>
        {action}
      </div>
      {body}
    </section>
  );
}
