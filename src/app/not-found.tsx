import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page">
      <h1 className="page-title">This page moved off stage</h1>
      <p className="page-sub">The address does not match anything here. Head back to the music.</p>
      <p style={{ marginTop: 22 }}>
        <Link className="btn-primary btn-small" href="/">
          Go home
        </Link>
      </p>
    </div>
  );
}
