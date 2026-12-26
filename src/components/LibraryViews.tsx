"use client";

import Link from "next/link";

import { Icons } from "./icons";
import { usePlayer } from "./PlayerProvider";
import { TrackList } from "./TrackCards";

export function LibraryView({ kind }: { kind: "liked" | "recent" }) {
  const { liked, recent } = usePlayer();
  const items = kind === "liked" ? liked : recent;
  const Icon = kind === "liked" ? Icons.Heart : Icons.Clock;

  return (
    <>
      <h1 className="page-title">{kind === "liked" ? "Liked" : "Recent"}</h1>
      <p className="page-sub">
        {kind === "liked"
          ? "Songs you saved with the heart. Kept on this device only."
          : "Everything you have played on this device, newest first."}
      </p>

      {items.length === 0 ? (
        <div className="empty">
          <span className="empty-icon">
            <Icon />
          </span>
          <h2>{kind === "liked" ? "Nothing saved yet" : "Nothing played yet"}</h2>
          <p>
            {kind === "liked"
              ? "Tap the heart on any song or in the player and it lands here."
              : "Play a song from Home or Search and it shows up here for next time."}
          </p>
          <Link className="btn-primary btn-small" href={kind === "liked" ? "/" : "/search"}>
            {kind === "liked" ? "Browse music" : "Find a song"}
          </Link>
        </div>
      ) : (
        <section aria-label={kind === "liked" ? "Liked tracks" : "Recently played"}>
          <div className="section-head">
            <span className="section-count">{items.length} {items.length === 1 ? "track" : "tracks"}</span>
          </div>
          <TrackList items={items} numbered={kind === "liked"} />
        </section>
      )}
    </>
  );
}
