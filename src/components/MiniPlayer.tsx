"use client";

import { cleanAuthor, cleanTitle } from "@/lib/music";
import { Icons } from "./icons";
import { usePlayer } from "./PlayerProvider";

export function MiniPlayer() {
  const { current, meta, playing, loading, time, duration, actions } = usePlayer();
  const total = duration > 0 ? duration : (meta?.duration ?? 0);
  const pct = total > 0 ? Math.min(100, (time / total) * 100) : 0;

  if (!current) return <div className="mini" data-visible="false" aria-hidden="true" />;

  const title = cleanTitle(meta?.title ?? current.title);
  const author = cleanAuthor(meta?.author ?? current.author);

  return (
    <div className="mini" data-visible="true" data-playing={playing}>
      <button type="button" className="mini-open" onClick={() => actions.setExpanded(true)}>
        <span className="sr-only">Open player </span>
        <span className="mini-art">
          <img src={current.thumbnail} alt="" decoding="async" width={46} height={46} />
        </span>
        <span className="mini-text">
          <span className="mini-title">{title}</span>
          <span className="mini-author">{author}</span>
        </span>
      </button>
      <button
        type="button"
        className="icon-btn mini-btn"
        aria-label={playing ? "Pause" : "Play"}
        onClick={(event) => {
          event.stopPropagation();
          actions.toggle();
        }}
      >
        {loading ? <span className="spinner" aria-hidden="true" /> : playing ? <Icons.Pause /> : <Icons.Play />}
      </button>
      <button type="button" className="icon-btn mini-btn" aria-label="Next track" onClick={actions.next}>
        <Icons.Next />
      </button>
      <span className="mini-progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
