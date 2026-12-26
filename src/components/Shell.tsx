"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { BrandMark, Icons } from "./icons";
import { MiniPlayer } from "./MiniPlayer";
import { NowPlaying } from "./NowPlaying";

const NAV = [
  { href: "/", label: "Home", Icon: Icons.Home },
  { href: "/search", label: "Search", Icon: Icons.Search },
  { href: "/liked", label: "Liked", Icon: Icons.Heart },
  { href: "/recent", label: "Recent", Icon: Icons.Clock },
];

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  return (
    <div className="app">
      <aside className="side">
        <Link className="brand" href="/" aria-label="Liltra home">
          <BrandMark className="brand-mark" />
          <span className="brand-name">Liltra</span>
        </Link>
        <nav className="nav" aria-label="Primary">
          {NAV.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="nav-link" aria-current={isActive(pathname, href) ? "page" : undefined}>
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <p className="side-note">Audio first. Video when you want it. Lyrics that keep time.</p>
          <p className="side-credit">Streams relayed from YouTube · Lyrics by NetEase &amp; LRCLIB</p>
        </div>
      </aside>

      <main className="main" id="main">
        {children}
      </main>

      <NowPlaying />
      <MiniPlayer />

      <nav className="tabbar" aria-label="Primary">
        {NAV.map(({ href, label, Icon }) => (
          <Link key={href} href={href} className="tab" aria-current={isActive(pathname, href) ? "page" : undefined}>
            <Icon />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
