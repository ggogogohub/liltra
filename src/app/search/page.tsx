import type { Metadata } from "next";
import Link from "next/link";

import { SearchBox } from "@/components/SearchBox";
import { SearchEmpty, SearchLanding } from "@/components/SearchViews";
import { TrackGrid, TrackList } from "@/components/TrackCards";
import { searchVideos } from "@/lib/innertube";
import { looksLikeSong } from "@/lib/music";
import type { Track } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Search" };

type Filter = "all" | "songs" | "videos";

function parseFilter(raw: string | undefined): Filter {
  return raw === "songs" || raw === "videos" ? raw : "all";
}

function hrefFor(query: string, filter: Filter): string {
  const params = new URLSearchParams({ q: query });
  if (filter !== "all") params.set("type", filter);
  return `/search?${params.toString()}`;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const params = await searchParams;
  const query = (params.q ?? "").trim().slice(0, 120);
  const filter = parseFilter(params.type);

  if (!query) {
    return (
      <div className="page">
        <SearchLanding />
      </div>
    );
  }

  let results: Track[] = [];
  let failed = false;
  try {
    results = await searchVideos(query, 36);
  } catch (err) {
    failed = true;
    console.warn(`[search] "${query}" failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  const songs = results.filter((t) => looksLikeSong(t.title, t.author));
  const showSongs = filter === "songs" || filter === "all";
  const showVideos = filter === "videos" || filter === "all";
  const songItems = showSongs ? songs.slice(0, filter === "all" ? 12 : 36) : [];
  const videoItems = showVideos ? results : [];
  const nothing = !failed && songItems.length === 0 && videoItems.length === 0;

  return (
    <div className="page">
      <h1 className="page-title">Search</h1>
      <SearchBox key={query} initialQuery={query} />

      {failed ? (
        <div className="empty">
          <h2>Search is not answering right now</h2>
          <p>YouTube did not respond. Try again in a moment.</p>
          <Link className="btn-primary btn-small" href={hrefFor(query, filter)}>
            Try again
          </Link>
        </div>
      ) : (
        <>
          <nav className="tabs" aria-label="Result type">
            {(["all", "songs", "videos"] as const).map((f) => (
              <Link key={f} className="tab-pill" href={hrefFor(query, f)} aria-current={filter === f ? "true" : undefined} scroll={false}>
                {f === "all" ? "Everything" : f === "songs" ? `Songs${songs.length ? ` (${songs.length})` : ""}` : `Videos${results.length ? ` (${results.length})` : ""}`}
              </Link>
            ))}
          </nav>

          {nothing ? <SearchEmpty query={query} /> : null}

          {songItems.length > 0 ? (
            <section aria-labelledby="results-songs">
              <div className="section-head">
                <h2 className="section-title" id="results-songs">
                  Songs
                </h2>
                <span className="section-count">Tap one to listen without video</span>
              </div>
              <TrackGrid items={songItems} />
            </section>
          ) : null}

          {videoItems.length > 0 ? (
            <section aria-labelledby="results-videos">
              <div className="section-head">
                <h2 className="section-title" id="results-videos">
                  Videos
                </h2>
                <span className="section-count">{videoItems.length} results</span>
              </div>
              <TrackList items={videoItems} />
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
