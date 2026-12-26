"use client";

import { Icons } from "./icons";
import { usePlayer } from "./PlayerProvider";

export function MiniPlayer() {
  const { current, meta, playing, loading, time, duration, actions } = usePlayer();
  const total = duration > 0 ? duration : (meta?.duration ?? 0);
  const pct = total > 0 ? Math.min(100, (time / total) * 100) : 0;

  if (!current) return <div className="mini" data-visible="false" aria-hidden="true" />;

  return (
    <div className="mini" data-visible="true">
      <button type="button" className="mini-open" onClick={() => actions.setExpanded(true)} aria-label={`Open player for ${current.title}`}>
        <span className="mini-art">
          <img src={current.thumbnail} alt="" width={44} height={44} />
        </span>
        <span className="mini-text">
          <span className="mini-title" style={{ display: "block" }}>
            {meta?.title ?? current.title}
          </span>
          <span className="mini-author" style={{ display: "block" }}>
            {meta?.author ?? current.author}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={playing ? "Pause" : "Play"}
        onClick={(event) => {
          event.stopPropagation();
          actions.toggle();
        }}
      >
        {loading ? <span className="spinner" aria-hidden="true" /> : playing ? <Icons.Pause /> : <Icons.Play />}
      </button>
      <button type="button" className="icon-btn" aria-label="Next track" onClick={actions.next}>
        <Icons.Next />
      </button>
      <span className="mini-progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
