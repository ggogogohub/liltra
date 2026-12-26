# Liltra

Music on the web that starts the moment you press play.

A song opens as audio, so there is no video to load and nothing to watch. It keeps playing with the screen off. If you want the picture, flip to video from the player and the song carries on from the same second. Lyrics scroll in time and seek when you tap a line.

No account. No ads. Nothing to sign up for.

Live: https://liltra-music.vercel.app
Source: https://github.com/ggogogohub/liltra

## The name and the mark

Liltra comes from lilt (a light, lifting rhythm) and the suffix behind names like lyra. It reads the same in any language and it sits comfortably next to the big streaming brands without copying any of them.

The icon is built from three parts: an open pearl ring, a coral wave running through it, and a single pearl at the end of the wave. It is drawn as vector shapes in `scripts/gen-icons.mjs` and rasterised to every size the web needs: favicon, home screen icons, a maskable icon for Android, the Apple touch icon, and a 1200×630 Open Graph card. The same geometry is inlined as `<BrandMark />` for the app itself, so the logo on screen and the icon on your home screen are the same drawing.

### Domains and handles

Checked on 2026-12-26 through Vercel's registrar. None of these are purchased yet.

| Name | Status | First year |
| --- | --- | --- |
| liltra.fm | available | $99 |
| liltra.app | available | $14.99 |
| getliltra.com | available | $11.90 |
| listentoliltra.com | available | $11.90 |
| liltra.co | available | $29.99 |
| liltra.io | available | $14.99 (renews at $66.70) |
| liltra.net | available | $13.50 |
| liltra.org | available | $9.99 |
| liltra.com, liltra.music | taken | |
| liltra.vercel.app | taken by another project | |

Handles: GitHub user `liltra` is taken, so the repository lives at `ggogogohub/liltra`. `getliltra`, `liltra-app`, `liltra-music` and `liltrahq` are free on GitHub. `liltra` is free on npm. Until a domain is bought, the app is served from `liltra-music.vercel.app`, and setting `NEXT_PUBLIC_SITE_URL` switches every canonical and Open Graph link in one step.

## What it does

- **Home.** A short hero with one large "Start listening" button and a featured pick, then shelves: Jump back in and Made for you (built on this device from what you have played and liked), then Today's hits, Fresh drops, Low light, lo-fi, Throwback anthems, Slow and acoustic, Party starters, and Trending on YouTube. Rails scroll sideways inside their own track; the page itself never scrolls sideways.
- **Search.** Songs in a grid, videos in a list, with a Songs / Videos / Everything switch and mood chips before you type anything.
- **Liked and Recent.** Saved in `localStorage` on your device. Libraries saved under the old name are read once and kept.
- **Player.** Audio and video modes share one position. Audio mode never shows video: it shows the artwork, even when playback runs through YouTube's embed behind it. Only Video mode shows the picture. You get a seek bar, shuffle, repeat, like, next and previous, Picture in Picture for video, and lock screen controls through the Media Session API. In Audio mode a Lyrics button sits on the artwork; it swaps the artwork for the lyrics card inside the stage, and Hide lyrics brings the artwork back.
- **Lyrics.** Synced lines from NetEase Cloud Music (with LRCLIB and lyrics.ovh as fallbacks) highlight and scroll as the song plays. Tap a line to jump there. If only plain lyrics exist, you get those; if none exist, the player says so.
- **Installable.** A web app manifest, maskable icons and a small service worker make it a home screen app on Android, iOS and desktop. Thumbnails are cached, most recent 240 kept, and app shells are cached so a cold launch is instant.
- **Made to be used by keyboard and screen reader.** Every control has an accessible name that matches its visible text, focus rings are visible, motion respects `prefers-reduced-motion`, and cards are real buttons.

## How it works

```
Browser ──► /  /search  /liked  /recent     Next.js App Router
   │
   ├─ /api/player?v=ID   resolvePlayer()  → audio-only AAC URL + HLS master URL
   ├─ /api/stream?t=…    signed relay for the audio-only MP4 (Range passthrough, one retry on 403 or 410)
   ├─ /api/hls?t=…       signed relay for HLS playlists and segments, URLs rewritten in place
   ├─ /api/lyrics        getLyrics(): NetEase Cloud Music → LRCLIB → lyrics.ovh, fetched by the client for every track
   └─ /api/for-you       search seeds = artists from recent and liked, returns up to 16 unseen songs
```

The browser never calls YouTube's data API directly. youtubei.googleapis.com refuses cross-origin preflights and googlevideo.com sends no CORS headers, so the server fetches on the browser's behalf. Every media URL carries an HMAC-SHA256 token that names the upstream host and is rejected unless it points at `*.googlevideo.com`. The one direct connection is YouTube's official IFrame player, which is loaded only when the relay returns 5xx and runs the video on the listener's connection.

Audio mode uses the adaptive AAC stream (about 128 kbps) in a plain `<audio>` element. No video is downloaded and no `<video>` is on the page until you ask for it. Video mode loads the HLS master, played through hls.js or natively on Safari.

Lyrics are looked up server side with a few query attempts: title and artist, then title, then free text. Results are scored on whether they are synced, their length match, and how close their duration is to the track.

### Files worth knowing

| Path | Role |
| --- | --- |
| `src/lib/innertube.ts` | InnerTube clients (IOS_PRODUCER, IOS, ANDROID for playback; ANDROID_VR for feeds), parsing, `resolvePlayer` |
| `src/lib/lyrics.ts` | NetEase → LRCLIB → lyrics.ovh lookup and scoring |
| `src/lib/music.ts` | Title cleaning, `parseLrc`, `formatTime` |
| `src/lib/shelves.ts` | Home shelf definitions and filtering |
| `src/lib/token.ts` | Signed stream tokens and the upstream allow list |
| `src/lib/upstream.ts` | Header passthrough and m3u8 rewriting |
| `src/app/api/{player,stream,hls,lyrics,for-you}/route.ts` | API routes |
| `src/components/ForYou.tsx` | Jump back in and Made for you shelves, built from device history |
| `src/components/PlayerProvider.tsx` | Queue, audio, video and YouTube embed engines, mode switching, Media Session, liked and recent |
| `src/components/NowPlaying.tsx` | Player pane: desktop rail and mobile sheet, lyrics, PiP |
| `src/components/Shell.tsx`, `MiniPlayer.tsx`, `TrackCards.tsx` | App frame and cards |
| `src/app/globals.css` | Design tokens and layout |
| `public/{manifest.webmanifest,sw.js,icons/*,og.png}` | PWA and sharing assets |
| `scripts/gen-icons.mjs` | Regenerates every icon and the Open Graph image |

## Run it locally

```bash
npm install
printf 'LILTRA_SECRET=%s\n' "$(openssl rand -hex 32)" > .env.local
npm run dev
```

Open http://localhost:3000. `LILTRA_SECRET` signs media tokens and must be at least 16 characters. It is required in production and the app throws without it. Development falls back to a throwaway value. The older name `ULTRA_SECRET` still works if you already have one set.

```bash
npm run typecheck
npm run build && npm run start
npm run icons     # redraw the icon set after editing scripts/gen-icons.mjs
```

## Deploy to Vercel

```bash
vercel link --yes --project liltra
printf '%s' "<secret>" | vercel env add LILTRA_SECRET production
vercel --prod
```

Set `NEXT_PUBLIC_SITE_URL` once a custom domain is live so canonical and sharing links follow it.

Optional: `YOUTUBE_COOKIE` is a `Cookie` header value copied from a signed in youtube.com session. It is sent only with InnerTube `/player` requests. Read the next section before relying on it.

## Limits

**The relay depends on InnerTube client versions YouTube still accepts.** Older client versions (for example IOS 20.10.4 and ANDROID_VR 1.60.19) get `LOGIN_REQUIRED` ("Sign in to confirm you're not a bot") for nearly every video from server IPs. With current versions (IOS 21.26.4, ANDROID 21.26.364) the relay works from Vercel again; if YouTube starts refusing again, update the client constants in `src/lib/innertube.ts`. When the relay fails the player mounts YouTube's official IFrame player inside the Now playing card and plays the track on the listener's own connection, the same way YouTube's site and apps do. That is the mechanism apps like Video Lite++ use: they show YouTube's player to the user, not a relay. It is not a bypass and it does not fetch streams directly. It needs nothing from the server and no sign in. Controls, seek, lyrics, the mini player and the lock screen stay wired to it. A video whose owner has blocked playback outside YouTube shows a message saying so; on a network YouTube flags, the embed shows the same sign in check and the player reports that playback outside YouTube was refused. An operator can supply `YOUTUBE_COOKIE` to lift the check for their own deployment; when the relay works it is used first.

**Lyrics do not depend on the relay.** `/api/player` no longer waits on lyric providers; the page asks `/api/lyrics` in parallel, which tries NetEase Cloud Music first (synced LRC), then LRCLIB, then lyrics.ovh plain text.

**InnerTube is undocumented.** Google can change it at any time. If playback breaks for everything at once, `resolvePlayer` in `src/lib/innertube.ts` is where clients and context are set.

**Video needs HLS.** If a video has no HLS stream, the player stays in audio mode and tells you.

**Lyrics depend on third-party providers.** NetEase Cloud Music, LRCLIB and lyrics.ovh are unofficial or best-effort services; instrumentals, brand new releases and obscure tracks may have none. The panel says so instead of showing empty lines.

**Bandwidth.** Audio and video pass through Vercel Functions. Check your plan's limits before sharing the link widely. Segments are sent with `Cache-Control: private, max-age=3600, immutable`.

**Picture in Picture** needs a browser that supports it and a playing video.

**The YouTube watermark is masked, not removed.** YouTube's IFrame player draws its own logo, title and share controls inside a cross origin frame, and the API option that used to hide the branding (`modestbranding`) no longer does. A dark gradient scrim over the top and bottom edges of the stage covers that strip, in the open video stage and in the 88×50 mini bar. It is a visual cover only: the embed is still YouTube's player, and hiding YouTube's branding may conflict with YouTube's embed rules, so treat it as a stopgap rather than a guarantee.

**No offline downloads.** Liltra plays through YouTube; there is no licensed file source and YouTube's terms do not allow saving its streams as downloads. Only the app shell and thumbnails are cached by the service worker, so the app opens offline but playback needs a connection.

**Background play works on the relay path, not on the embed.** The relay players (`<audio>` and hls.js video) keep playing when the phone is locked or the app is switched away, through the lock screen controls. Audio mode keeps a DOM-attached `<audio>` element, sets `navigator.audioSession.type = "playback"` on Safari and unlocks audio inside the track tap on touch devices so iOS treats it as real playback; on touch, the embed runs first and is retired once relay audio actually starts, and `NotAllowedError` falls back to the embed. That design was verified in Playwright WebKit (iPhone 14 profile) and desktop WebKit/Chromium, not on a physical locked iPhone. YouTube's embedded player still pauses when an iPhone home screen app is backgrounded or the screen locks, and a web page cannot change that.

## Verification

- `npx tsc --noEmit` passes. `next build` passes.
- API routes on a local production build: `/api/player` returned audio, HLS and 46 synced lyric lines for `dQw4w9WgXcQ`; `/api/stream` answered 206 for `bytes=0-1023`, for a range around 3 MB, and for an open range; `/api/hls` returned master and variant playlists with every URL rewritten to `/api/hls?t=…` and no raw googlevideo links. Bad tokens and bad ids return 400.
- Screen sizes checked in Chrome: 1440×900, 1340×900, 1280×800, 1180×820, 1024×768, 820×1180, 768×1024, 390×844 (touch) and 844×390 landscape. No horizontal overflow at any of them. Between 1180 and 1339 px the home hero stacks to one column so the headline never breaks mid word. Touch screens get 40 px or taller targets for the mode switch, chips, icon buttons and seek bar.
- Controls clicked in Chrome at phone and desktop sizes: hero Start listening, featured pick, shelf arrows, search field with Enter and with the Search button, Songs and Videos tabs, cards and rows, like, shuffle, repeat, next, previous, retry, seek by slider and by lyric line, Audio and Video switch in both directions with the position kept, Picture in Picture, mini player pause and play, sheet open and close, and the tab bar and side nav links. Playback continued across client side navigation and the mini player showed a clear failed state when a track was blocked.
- Video mode uses hls.js whenever Media Source is available, with native HLS as the fallback. Chrome on macOS reports native HLS support and then fails to open the stream, so hls.js is tried first.
- Lighthouse on the production build: desktop Accessibility 100, Best Practices 100, SEO 100, Agentic Browsing 100 (51 audits, none failed); mobile the same four scores (49 audits, none failed).
- Embed fallback, checked in Chrome at 1440×900 and 390×844 touch. With the relay answer for `dQw4w9WgXcQ` forced to 502, the Now playing card mounted the YouTube IFrame player at 344×194 on desktop and 350×197 in the phone sheet, playback reached the playing state, the clock advanced from 0:06 to 0:10 and the duration read 3:33. Pause froze the clock, play resumed it, the seek slider jumped to 2:02, clicking a lyric line jumped the video to that line and the active line followed, Media Session reported the track with album "Liltra · YouTube", and the mini progress bar tracked playback. On the phone the video kept playing with the sheet closed and the mini player showed the playing state; opening the sheet showed the embed and 46 synced lyric lines fetched through `/api/lyrics`. Next track tore down the old iframe and started the new one (one iframe in the page). A video that the embed refused showed "The owner of this video does not allow playback outside YouTube" with Retry, and the mini player showed the failed state. The Relay path was re-checked without the mock: audio played with no iframe, switching to Video kept the position and played 1920×1080 through hls.js, and the console stayed clean.
- Phone layout fixes, checked in Chrome at 390×844 and 1440×900: the tab bar is a floating dock 348×60 sitting 10 px above the bottom edge; the page top and sheet header add `safe-area-inset-top` instead of a tall header, and the sheet glow is off on phones. The phone sheet is exactly viewport height (`100dvh`), so the last lyric lines scroll into view. In embed mode the closed sheet becomes a 66 px bar above the dock with the live 88×50 video, title, previous, play/pause and next; tapping the bar reopens the 844 px sheet, and the regular mini player is hidden. On relay playback the regular mini player still opens the sheet. On a coarse pointer device the embed player is built when the page loads and a track tap calls `loadVideoById` inside the tap handler itself (seen as a YouTube command message 1 ms after the click, before `/api/player` answered); when the relay answer is 200 the embed is stopped and the relay audio takes over. The 16:9 video box uses a percentage padding rather than `aspect-ratio` because Safari sized the flex item wrong (the video showed as a 50 px strip on iPhone); the stage is now 350×197 in WebKit at 390 pt wide. Checked in Playwright WebKit with an iPhone 14 profile against the local production build: one tap on a search result reached the playing state with one iframe, collapsed bar 88×50, open sheet 350×197 with the video filling it, sheet scrolls inside the viewport, relay answer 200 leaves the iframe stopped and hidden with the regular mini player shown. Xcode 27.3's iOS 27.3 simulator Safari (booted headless) loaded the search page and showed the dock; its touch input could not be driven from the command line here (no Simulator.app UI, no idb), so the interactive WebKit run above stands in for it. Not run on a physical iPhone.
- Third round, checked in Playwright WebKit with an iPhone 14 profile against the local production build (relay forced to 502 so playback uses the embed): Audio mode shows the 172×172 artwork in the open sheet (embed still playing, hidden) and the artwork in the 88×50 closed bar; switching to Video shows the 354×199 embed with the scrim over it and switching back restores the artwork without stopping playback. Controls sit at y 394–458 (audio) and 421–485 (video) on a 664 px viewport with no scroll needed; the audio sheet fits exactly (610/610) and the video sheet overflows by 1 px, with the lyrics pane at 100 px (audio) and 80 px (video). The home page's document width is 390 = viewport, `window.scrollX` stays 0 when the window is asked to scroll, and a rail still scrolls (240 requested, clamped to its 162 px max). With `liltra.recent.v1` / `liltra.liked.v1` seeded, home shows Jump back in and Made for you ahead of the static shelves; playing and liking a real track writes both lists and they survive a reload. The history write moved from mount effects to the like / play actions because the old effect wrote `[]` over storage during the first hydration and could wipe history on an immediate reload. Desktop WebKit at 1440×900: document width 1440, audio artwork 296×296 with embed hidden, video stage 344×194 with embed visible and scrim shown. `/api/for-you` returns 15 song items for seed "Rick Astley", excludes the id passed in `exclude`, and answers 400 for empty or control-character-only seeds.
- Relay, lyrics and background-play pass (local production build): `/api/player` resolves 8/8 test videos from Vercel (`iad1`) after updating InnerTube clients; `/api/stream` answers 206 for ranges at 0, 1 MB and 3 MB; `/api/hls` master is 200. `/api/lyrics` finds synced lyrics for 14/14 real songs (NetEase primary, LRCLIB fallback) and returns none for an unknown title. Playwright WebKit (iPhone 14, 390×664 and desktop 1440×900) and Chromium (1440×900): relay audio plays (`<audio>` in DOM, `/api/stream` src, no iframe, `audioSession.type === "playback"`), the Lyrics button on the artwork opens a card inside `.stage` (296×296 desktop, 280×208 phone) with no bottom section, source "via NetEase" and 116 lines for Shape of You, the active line advances, clicking a line seeks to it, Hide restores the artwork, Video mode hides lyrics and switching back keeps playing, no console errors and no horizontal overflow. UI duration shows 4:23 (API value) rather than WebKit's doubled 8:46.
- Live checks on `liltra-music.vercel.app`: home, search, liked, recent, manifest, icons, `/api/player?v=dQw4w9WgXcQ` (200 with audio, HLS and synced lyrics), `/api/stream` range request (206), `/api/hls` master playlist with rewritten URLs. Gated videos return 502 with the sign in message shown in the player.
