"use client";

import { useEffect, useRef } from "react";

import { cleanAuthor, cleanTitle } from "@/lib/music";
import { observeForPrefetch } from "@/lib/render-prefetch";
import type { Shelf as ShelfData } from "@/lib/shelves";
import type { Track } from "@/lib/types";
import { Equalizer, Icons } from "./icons";
import { usePlayer } from "./PlayerProvider";

/** "Artist - Song (Official Audio)" reads as "Artist - Song" on screen; raw titles stay untouched for lyric matching. */
function displayTrack(track: Track): { title: string; author: string } {
  return { title: cleanTitle(track.title), author: cleanAuthor(track.author) };
}

interface TrackCardProps {
  track: Track;
  kind: "song" | "video";
  active: boolean;
  playing: boolean;
  onPlay: () => void;
}

/** Resolve-on-render: a rendered track starts resolving its stream in the background (see render-prefetch). */
function usePrefetchRef<T extends HTMLElement>(trackId: string) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return observeForPrefetch(el, trackId);
  }, [trackId]);
  return ref;
}

export function TrackCard({ track, kind, active, playing, onPlay }: TrackCardProps) {
  const live = active && playing;
  const view = displayTrack(track);
  const prefRef = usePrefetchRef<HTMLButtonElement>(track.id);
  return (
    <button
      ref={prefRef}
      type="button"
      className="track-card"
      data-kind={kind}
      data-active={active}
      onClick={onPlay}
      aria-current={active ? "true" : undefined}
    >
      <span className="sr-only">Play </span>
      <span className="card-art">
        <img
          src={track.thumbnail}
          alt=""
          loading="lazy"
          decoding="async"
          width={320}
          height={kind === "video" ? 180 : 320}
        />
        {track.durationText && kind === "video" ? <span className="card-dur">{track.durationText}</span> : null}
        <span className="card-play" aria-hidden="true">
          {live ? <Equalizer /> : <Icons.Play />}
        </span>
      </span>
      <span className="card-title">{view.title}</span>
      <span className="card-author">{view.author}</span>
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
  const { currentId, playing, play } = useTrackPlayer();
  return (
    <div className="grid">
      {items.map((track, i) => (
        <TrackCard
          key={track.id}
          track={track}
          kind="song"
          active={currentId === track.id}
          playing={playing}
          onPlay={() => play(items, i)}
        />
      ))}
    </div>
  );
}

function TrackRow({
  track,
  index,
  numbered,
  active,
  playing,
  onPlay,
}: {
  track: Track;
  index: number;
  numbered: boolean;
  active: boolean;
  playing: boolean;
  onPlay: () => void;
}) {
  const view = displayTrack(track);
  const prefRef = usePrefetchRef<HTMLButtonElement>(track.id);
  return (
    <li>
      <button
        ref={prefRef}
        type="button"
        className="row"
        data-active={active}
        onClick={onPlay}
        aria-current={active ? "true" : undefined}
      >
        <span className="sr-only">Play </span>
        <span className="row-index">{active && playing ? <Equalizer /> : numbered ? index + 1 : null}</span>
        <span className="row-art">
          <img src={track.thumbnail} alt="" loading="lazy" decoding="async" width={128} height={72} />
        </span>
        <span className="row-text">
          <span className="row-title">{view.title}</span>
          <span className="row-author">{view.author}</span>
        </span>
        <span className="row-dur">{active ? (playing ? "Playing" : "Paused") : track.durationText}</span>
      </button>
    </li>
  );
}

export function TrackList({ items, numbered = false }: { items: Track[]; numbered?: boolean }) {
  const { currentId, playing, play } = useTrackPlayer();
  return (
    <ul className="list">
      {items.map((track, i) => {
        const active = currentId === track.id;
        return (
          <TrackRow
            key={track.id}
            track={track}
            index={i}
            numbered={numbered}
            active={active}
            playing={playing}
            onPlay={() => play(items, i)}
          />
        );
      })}
    </ul>
  );
}

export function Shelf({ shelf }: { shelf: ShelfData }) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const { currentId, playing, play } = useTrackPlayer();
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
            playing={playing}
            onPlay={() => play(shelf.items, i)}
          />
        ))}
      </div>
    </section>
  );
}

/** Wide hero tile for the first track of the lead shelf. */
export function Featured({ items }: { items: Track[] }) {
  const { actions } = usePlayer();
  const track = items[0];
  const prefRef = usePrefetchRef<HTMLButtonElement>(track?.id ?? "");
  if (!track) return null;
  const view = displayTrack(track);
  return (
    <button ref={prefRef} type="button" className="featured" onClick={() => actions.playQueue(items, 0)}>
      <span className="sr-only">Play </span>
      <img className="featured-art" src={track.thumbnail} alt="" decoding="async" width={720} height={450} />
      <span className="featured-scrim" aria-hidden="true" />
      <span className="featured-body">
        <span className="featured-kicker">Start here</span>
        <span className="featured-title">{view.title}</span>
        <span className="featured-author">{view.author}</span>
      </span>
      <span className="featured-play" aria-hidden="true">
        <Icons.Play />
      </span>
    </button>
  );
}

export function HeroPlay({ items }: { items: Track[] }) {
  const { actions } = usePlayer();
  return (
    <button type="button" className="btn-primary" disabled={items.length === 0} onClick={() => actions.playQueue(items, 0)}>
      <Icons.Play />
      Start listening
    </button>
  );
}
