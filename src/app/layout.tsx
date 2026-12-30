import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { PlayerProvider } from "@/components/PlayerProvider";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { Shell } from "@/components/Shell";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display-face",
  display: "swap",
});

const instrument = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-body-face",
  display: "swap",
});

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://liltra-music.vercel.app";
const DESCRIPTION = "Free music with synced lyrics. Songs start as audio, with video on demand and nothing in the way.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Liltra · Just listen.", template: "%s · Liltra" },
  description: DESCRIPTION,
  applicationName: "Liltra",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Liltra", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
  openGraph: {
    title: "Liltra",
    description: DESCRIPTION,
    type: "website",
    siteName: "Liltra",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Liltra. Just listen." }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Liltra",
    description: DESCRIPTION,
    images: ["/og.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#08080a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: the tiny inline script below adds the "js" class to <html> before React hydrates.
    <html lang="en" className={`${bricolage.variable} ${instrument.variable}`} suppressHydrationWarning>
      <head>
        {/* Lets CSS hide the mobile sheet and card actions at rest only when scripting is available. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <link rel="preconnect" href="https://i.ytimg.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://i.ytimg.com" />
        {/* The YouTube embed is now the first audible source on an uncached tap
            (embed-first, with seamless handover to the audio stream), so its
            host connection is warmed in the shell too — DNS+TLS for
            www.youtube.com must not sit on the tap's path. */}
        <link rel="preconnect" href="https://www.youtube.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://www.youtube.com" />
        {/* The phone resolves tracks straight from the Invidious instance; warming
            its connection in the shell takes DNS+TLS off the first tap's path. */}
        <link rel="preconnect" href="https://yt.chocolatemoo53.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://yt.chocolatemoo53.com" />
      </head>
      <body>
        <PlayerProvider>
          <Shell>{children}</Shell>
        </PlayerProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
