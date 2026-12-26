import type { Metadata, Viewport } from "next";
import { Fraunces, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { PlayerProvider } from "@/components/PlayerProvider";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { Shell } from "@/components/Shell";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  axes: ["opsz", "SOFT"],
});

const instrument = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://youtube-ultra.vercel.app"),
  title: { default: "YouTube Ultra", template: "%s · YouTube Ultra" },
  description: "Ad-free music with synced lyrics, audio-first playback and video on demand. Install it to your home screen.",
  applicationName: "YouTube Ultra",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "YouTube Ultra", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  formatDetection: { telephone: false },
  openGraph: { title: "YouTube Ultra", description: "Just listen. Music first, video on demand, lyrics for every song.", type: "website" },
};

export const viewport: Viewport = {
  themeColor: "#0c0a09",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${instrument.variable}`}>
      <head>
        {/* Lets CSS hide the mobile sheet and card actions at rest only when scripting is available. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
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
