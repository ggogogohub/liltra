"use client";

import { useRef } from "react";

import type { Shelf as ShelfData } from "@/lib/shelves";
import type { Track } from "@/lib/types";
import { Icons } from "./icons";
import { usePlayer } from "./PlayerProvider";

interface TrackCardProps {
  track: Track;
  kind: "song" | "video";
  active: boolean;
  onPlay: () => void;
}

export function TrackCard({ track, kind, active, onPlay }: TrackCardProps) {
  return (
    <button type="button" className="track-card" data-kind={kind} data-active={active} onClick={onPlay} aria-label={`Play ${track.title}`}>
      <span className="card-art">
        <img src={track.thumbnail} alt="" loading="lazy" width={320} height={kind === "video" ? 180 : 320} />
        {track.durationText ? <span className="card-dur">{track.durationText}</span> : null}
        <span className="card-play" aria-hidden="true">
          <Icons.Play />
        </span>
      </span>
      <span className="card-title">{track.title}</span>
      <span className="card-author" style={{ display: "block" }}>
        {track.author}
      </span>
    </button>
  );
}

/** Shared play behaviour: tapping the track that is already loaded toggles it instead of restarting. */
export function useTrackPlayer() {
  const { current, playing, actions } = usePlayer();
  return {
    currentId: current?.id ?? null,
    playing,
    play: (items: Track[], index: number) => {
      const track = items[index];
      if (track && current?.id === track.id) actions.toggle();
      else actions.playQueue(items, index);
    },
  };
}

export function TrackGrid({ items }: { items: Track[] }) {
  const { currentId, play } = useTrackPlayer();
  return (
    <div className="grid">
      {items.map((track, i) => (
        <TrackCard key={track.id} track={track} kind="song" active={currentId === track.id} onPlay={() => play(items, i)} />
      ))}
    </div>
  );
}

export function TrackList({ items, numbered = false }: { items: Track[]; numbered?: boolean }) {
  const { currentId, play } = useTrackPlayer();
  return (
    <ul className="list">
      {items.map((track, i) => (
        <li key={track.id}>
          <button type="button" className="row" data-active={currentId === track.id} onClick={() => play(items, i)} aria-label={`Play ${track.title}`}>
            {numbered ? <span className="row-index">{i + 1}</span> : <span className="row-index" />}
            <span className="row-art">
              <img src={track.thumbnail} alt="" loading="lazy" width={256} height={144} />
            </span>
            <span className="row-text">
              <span className="row-title" style={{ display: "block" }}>
                {track.title}
              </span>
              <span className="row-author" style={{ display: "block" }}>
                {track.author}
              </span>
            </span>
            <span className="row-dur">{currentId === track.id ? "Playing" : track.durationText}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Shelf({ shelf }: { shelf: ShelfData }) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const { currentId, play } = useTrackPlayer();
  const headingId = `shelf-${shelf.id}`;

  function scrollRail(direction: 1 | -1) {
    const rail = railRef.current;
    if (!rail) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rail.scrollBy({ left: direction * rail.clientWidth * 0.8, behavior: reduce ? "auto" : "smooth" });
  }

  return (
    <section className="shelf" aria-labelledby={headingId}>
      <div className="shelf-head">
        <h2 className="shelf-title" id={headingId}>
          {shelf.title}
        </h2>
        <div className="shelf-nav">
          <button type="button" className="icon-btn" aria-label={`Scroll ${shelf.title} left`} onClick={() => scrollRail(-1)}>
            <Icons.ChevronLeft />
          </button>
          <button type="button" className="icon-btn" aria-label={`Scroll ${shelf.title} right`} onClick={() => scrollRail(1)}>
            <Icons.ChevronRight />
          </button>
        </div>
      </div>
      <div className="rail" ref={railRef}>
        {shelf.items.map((track, i) => (
          <TrackCard
            key={`${shelf.id}-${track.id}`}
            track={track}
            kind={shelf.kind}
            active={currentId === track.id}
            onPlay={() => play(shelf.items, i)}
          />
        ))}
      </div>
    </section>
  );
}

export function HeroPlay({ items }: { items: Track[] }) {
  const { actions } = usePlayer();
  return (
    <button type="button" className="btn-primary" disabled={items.length === 0} onClick={() => actions.playQueue(items, 0)}>
      <Icons.Play />
      Play music
    </button>
  );
}
