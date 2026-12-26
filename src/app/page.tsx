import Link from "next/link";

import { ForYou } from "@/components/ForYou";
import { Featured, HeroPlay, Shelf } from "@/components/TrackCards";
import { getShelves } from "@/lib/shelves";

export const revalidate = 1800;

export default async function HomePage() {
  const shelves = await getShelves();
  const ordered = [...shelves.filter((s) => s.kind === "song"), ...shelves.filter((s) => s.kind !== "song")];
  const lead = ordered[0];

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Free to play · No account</p>
          <h1 className="display">Just listen.</h1>
          <p className="lede">Music that starts without the video. Turn the picture on whenever you want it, and follow every line as it lands.</p>
          <div className="hero-actions">
            <HeroPlay items={lead?.items ?? []} />
            <Link className="btn-ghost" href="/search">
              Find a song
            </Link>
          </div>
        </div>
        {lead ? <Featured items={lead.items} /> : null}
      </header>

      <ForYou />

      {ordered.length === 0 ? (
        <div className="empty">
          <h2>Nothing to play just yet</h2>
          <p>The music feed did not answer. Refresh in a moment, or search for a song or artist instead.</p>
          <Link className="btn-primary btn-small" href="/search">
            Open search
          </Link>
        </div>
      ) : (
        ordered.map((shelf) => <Shelf key={shelf.id} shelf={shelf} />)
      )}

      <footer className="foot">Streams come from YouTube. Lyrics come from LRCLIB. Likes and history stay on this device.</footer>
    </div>
  );
}
