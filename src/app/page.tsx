import { HeroPlay, Shelf } from "@/components/TrackCards";
import { getShelves } from "@/lib/shelves";

export const revalidate = 1800;

export default async function HomePage() {
  const shelves = await getShelves();
  const ordered = [...shelves.filter((s) => s.kind === "song"), ...shelves.filter((s) => s.kind !== "song")];
  const lead = ordered[0];

  return (
    <div className="page">
      <header className="home-head">
        <div>
          <h1 className="display">Just listen.</h1>
          <p className="lede">Ad-free music that starts audio only. Turn video on whenever you want it.</p>
        </div>
        <HeroPlay items={lead?.items ?? []} />
      </header>

      {ordered.length === 0 ? (
        <div className="empty">
          <h2>Nothing to play just yet</h2>
          <p>The music feed did not answer. Refresh in a moment, or search for a song or artist instead.</p>
          <a className="btn-primary btn-small" href="/search">
            Open search
          </a>
        </div>
      ) : (
        ordered.map((shelf) => <Shelf key={shelf.id} shelf={shelf} />)
      )}

      <footer className="foot">Streams come from YouTube. Lyrics come from LRCLIB. Likes and history stay on this device.</footer>
    </div>
  );
}
