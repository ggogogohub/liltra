"use client";

import Link from "next/link";

import { Icons } from "./icons";
import { SearchBox } from "./SearchBox";

export const GENRES: Array<{ label: string; q: string }> = [
  { label: "Top hits", q: "top hits 2026" },
  { label: "Lo-fi", q: "lofi hip hop mix" },
  { label: "Acoustic", q: "acoustic love songs" },
  { label: "2000s throwbacks", q: "2000s throwback hits" },
  { label: "Party anthems", q: "party hits mix" },
  { label: "Hip hop", q: "hip hop hits" },
  { label: "R&B", q: "rnb hits" },
  { label: "Rock classics", q: "classic rock songs" },
  { label: "Country", q: "country hits" },
  { label: "Jazz", q: "jazz standards" },
  { label: "K-pop", q: "kpop hits" },
  { label: "Afrobeats", q: "afrobeats hits" },
  { label: "Bollywood", q: "bollywood hits" },
  { label: "Focus", q: "deep focus instrumental music" },
  { label: "Workout", q: "workout motivation music" },
  { label: "Sunday morning", q: "sunday morning acoustic playlist" },
];

export function SearchLanding() {
  return (
    <>
      <h1 className="page-title">What do you want to hear?</h1>
      <p className="page-sub">Search any song, artist or video. Songs play without video unless you turn it on.</p>
      <SearchBox />
      <div className="section-head">
        <h2 className="section-title">Start with a mood</h2>
      </div>
      <div className="chips">
        {GENRES.map((genre) => (
          <Link key={genre.q} className="chip" href={`/search?q=${encodeURIComponent(genre.q)}`}>
            {genre.label}
          </Link>
        ))}
      </div>
    </>
  );
}

export function SearchEmpty({ query }: { query: string }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icons.Search />
      </span>
      <h2>No results for “{query}”</h2>
      <p>Check the spelling, try an artist name, or pick a mood below.</p>
      <div className="chips" style={{ marginTop: 6 }}>
        {GENRES.slice(0, 6).map((genre) => (
          <Link key={genre.q} className="chip" href={`/search?q=${encodeURIComponent(genre.q)}`}>
            {genre.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
