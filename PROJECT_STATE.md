# PROJECT_STATE: Liltra
Updated: 2026-12-26

## Status
Rebranded from YouTube Ultra to Liltra and redesigned. Live in production at https://liltra-music.vercel.app (also reachable at the old https://youtube-ultra-ten.vercel.app). One open external limitation: YouTube's sign in check on `/player` (see Known risks).

## Brand
- Name: Liltra. Repo: https://github.com/ggogogohub/liltra (GitHub user `liltra` is taken; `getliltra`, `liltra-app`, `liltra-music`, `liltrahq` free). npm `liltra` free.
- Mark: open pearl ring, coral to rose wave, pearl dot. Source of truth: `scripts/gen-icons.mjs` (sharp). Inline version: `<BrandMark />` in `src/components/icons.tsx` (same geometry).
- Assets: `public/icons/{favicon-32,icon-192,icon-512,maskable-512,apple-touch-icon}.png`, `public/og.png` (1200x630).
- Domains checked through Vercel registrar on 2026-12-26, none bought: `liltra.fm` $99, `liltra.app` $14.99, `getliltra.com` $11.90, `listentoliltra.com` $11.90, `liltra.co` $29.99, `liltra.io` $14.99, `liltra.net` $13.50, `liltra.org` $9.99. Taken: `liltra.com`, `liltra.music`, `liltra.vercel.app`.
- Vercel project renamed `youtube-ultra` to `liltra`; added `liltra-music.vercel.app` as a project domain. Old alias still attached.
- `NEXT_PUBLIC_SITE_URL` overrides the canonical URL fallback in `src/app/layout.tsx` (now `https://liltra-music.vercel.app`).

## Design system
- Fonts: Bricolage Grotesque (display) and Instrument Sans (body), loaded with `next/font/google` as `--font-display-face` and `--font-body-face`.
- Tokens in `src/app/globals.css`: `--bg #08080a`, `--surface #141419`, `--paper #f5f2ec`, `--accent #ff6b4a`, `--accent-rose #ff437e`, `--accent-grad` coral to rose gradient. No purple.
- Layout: desktop three zones (side nav 238px, main, player rail 404px floating card). Under 1180px the rail becomes a bottom sheet opened from the floating mini player, with a glass tab bar.
- Components: `BrandMark`, `Equalizer` (icons.tsx), `Featured` and cleaned titles in TrackCards, NowPlaying with glow cover, MiniPlayer with sr-only label text, Shell side note.

## What exists
- Next.js 16.5.3 (App Router, Turbopack) + React 19.3.1 + TypeScript strict + hls.js.
- Server: `src/lib/{types,music,token,innertube,lyrics,shelves,upstream}.ts`; routes `src/app/api/{player,stream,hls,lyrics}/route.ts`.
- Client: `PlayerProvider`, `Shell`, `NowPlaying`, `LyricsPanel`, `MiniPlayer`, `SearchBox`, `SearchViews`, `TrackCards`, `LibraryViews`, `ServiceWorkerRegister`, `icons`.
- Playback engines in `PlayerProvider`: relay audio (`<audio>`), relay video (hls.js), and YouTube IFrame embed fallback. When `/api/player` returns 5xx or the fetch fails, `startEmbed` mounts YouTube's official IFrame player inside `.now-embed` (rendered in the Now playing stage, desktop rail or phone sheet), plays on the listener's connection, and fetches lyrics from `/api/lyrics`. Toggle, seek, prev/next, repeat, mode switch (preference only in embed), Media Session, mini player and lyric seek all route through the embed player. The embed player state is polled every 500 ms for time and duration. `destroyEmbed` + the mount effect teardown clear the player on track change; a retry of the same track bumps `embedRun` so the iframe is rebuilt.
- Pages: `/` (ISR 1800s), `/search`, `/liked`, `/recent`, `not-found`.
- PWA: manifest (Liltra, #08080a), `sw.js` caches `liltra-v1` and `liltra-thumbs-v1` (thumbnails cache first, newest 240), icons.
- Headers in `next.config.ts`: nosniff, strict referrer, permissions policy off for camera, mic, geolocation; cache rules for icons, og.png, sw.js.
- Env: `.env.local` holds `ULTRA_SECRET` locally. `LILTRA_SECRET` is preferred, `ULTRA_SECRET` still read as fallback. Vercel production still has only `ULTRA_SECRET`, which works through the fallback.
- localStorage keys: `liltra.liked.v1`, `liltra.recent.v1`, `liltra.mode.v1`. Old `ultra.*` keys are read once as fallback.
- LRCLIB user agent: `Liltra/1.0 (https://github.com/ggogogohub/liltra)`.

## Decisions
- IOS_PRODUCER for playback (audio AAC and HLS master), ANDROID_VR for search and feeds.
- Signed tokens restricted to `*.googlevideo.com`; audio retries once by re-resolving on 403 or 410; HLS retry only for master tokens.
- Display titles and authors pass through `cleanTitle` and `cleanAuthor`, raw values are kept for lyric lookup and shelf filtering.
- Thumbnails: pick the smallest available size at or above 480px for cards and 600px for the player.
- `html.js` class is added by an inline script with `suppressHydrationWarning` on `<html>`, keeping hidden at rest UI accessible without scripting.
- Kept old `youtube-ultra-ten.vercel.app` alias alive so existing links and installed PWAs keep working.

## Verification log
- Embed fallback (Chrome, local production build, 1440x900 and 390x844 touch): with `/api/player?v=dQw4w9WgXcQ` mocked to 502, the Now playing stage mounted the YouTube iframe (344x194 desktop, 350x197 phone sheet), state playing, clock 0:06 to 0:10, duration 3:33. Pause froze the clock, play resumed, slider seek jumped to 2:02, lyric-line click seeked to 1:03 with the active line following, Media Session album "Liltra · YouTube", mini progress 57%. Phone: playback continued with the sheet closed, mini showed playing; opening the sheet showed the embed and 46 synced lines from `/api/lyrics`. Next track destroyed the old iframe (one iframe in DOM) and started the new one. Embed error path (150) showed "The owner of this video does not allow playback outside YouTube." and the mini failed state. Relay path re-checked with no mock: audio played with no iframe, Video mode 1920x1080 via hls.js at readyState 4, console clean. PiP chip is hidden while the embed is active.
- Investigation notes for the unrestricted-playback question: Video Lite++ IPA is a WKWebView on m.youtube.com with injected JS that bridges YouTube's own web player to a native player; it does not use a secret API. Public Piped/Invidious mirrors were dead or denied; Cobalt API needs a JWT; a BotGuard PO token (bgutils-js + youtubei.js flow, minted locally in 0.3 s) still got LOGIN_REQUIRED from this network on the WEB client; a real Chrome on this network also gets the sign-in check, so the IP is flagged. The server-side relay cannot be lifted from Vercel; the client-side YouTube embed is the faithful equivalent.
- `npx tsc --noEmit`: clean.
- `next build`: clean. `/` static, `/search` dynamic, `/liked`, `/recent` static, API routes dynamic.
- Chrome checks (local production build): desktop home, featured tile, shelves, search with cleaned titles, playback of `dQw4w9WgXcQ` with active ring, equalizer, progress and synced lyrics, mobile grid, floating mini player, sheet open with glow and mode switch. No console errors.
- Screen matrix (Chrome device emulation): 1440x900, 1340x900, 1280x800, 1180x820, 1024x768, 820x1180, 768x1024, 390x844 touch, 844x390 landscape. No horizontal overflow. Breakpoint 1180 switches from side rail to mobile sheet layout.
- Interaction pass (emulated phone and desktop): hero Start listening, featured pick, shelf arrows (scrollLeft 2 to 602), search Enter and button, tabs Everything/Songs/Videos, cards and rows, like (aria-pressed + localStorage), shuffle, repeat, next, previous, Retry, seek by slider click (jumped to 1:51) and lyric click (seek to 0:35, active line updated), Audio to Video to Audio with position kept, Picture in Picture, mini pause/play, sheet open/close, mini and side nav links, 404 page with Go home.
- Video playback bug found and fixed: Chrome on macOS returns "maybe" from `canPlayType` for HLS, so the old branch set `video.src` to the m3u8 and failed with DEMUXER_ERROR_COULD_NOT_OPEN. `startVideo` now loads hls.js whenever `Hls.isSupported()` and uses native HLS only as fallback. Verified playing at 1280x720 desktop rail and 1920x1080 mobile sheet, readyState 4.
- Layout fix: hero stacks to one column between 1180 and 1339 px (headline was breaking mid word at 1180). Mini player sits 5 px above the tab bar. Coarse pointer media query raises mode buttons, chips, icon buttons and range to 40-44 px. Mini player shows "Couldn't play. Open for details." in accent red when a track fails.
- Lighthouse on the production build: desktop 100/100/100/100 (Accessibility, Best Practices, SEO, Agentic Browsing), 51 audits, 0 failed; mobile same scores, 49 audits, 0 failed.
- Live (liltra-music.vercel.app): home 200, search 200, liked 200, manifest 200, `/api/player?v=dQw4w9WgXcQ` 200, gated videos 502 with sign in message.

## Known risks
- YouTube anonymous `/player` returns `LOGIN_REQUIRED` for nearly every video from datacenter and home IPs. There is no login gate in the app (no auth code, no user accounts). The 502 message is the relay reporting YouTube's own response. Re-probed 2026-12-26 05:00 UTC: 10 videos, 9 gated, only `dQw4w9WgXcQ` OK; nine more InnerTube client/version combos all LOGIN_REQUIRED; six Piped and six Invidious public instances all error or deny. Google OAuth for end users would not lift this, because stream URLs only come from the InnerTube player call and that call is checked against the requesting server's session, not the listener's account. The only working lift for the relay is an operator supplied `YOUTUBE_COOKIE` on the server. Since the embed fallback, any video that YouTube allows to play in an embed plays in Liltra on a normal listener's connection, with audio/video handled by YouTube's own player. Videos whose owner disabled embedding (IFrame error 101/150) still cannot play in the page; the player says so. On a network YouTube flags (as on this test machine), the embed shows the same sign-in check and surfaces as error 150, so end-to-end embed playback of gated hit songs could not be observed from here; only `dQw4w9WgXcQ` played. The embed brings YouTube's own ads and shows video in both Audio and Video modes. Search, shelves, lyrics and UI are unaffected.
- googlevideo may pin media URLs to the request IP; `/api/player` and `/api/stream` run in separate invocations. Audio recovers by re-resolving; HLS variant 403s would need a URL refresh.
- Vercel Hobby bandwidth and function duration limits apply to relayed media.
- InnerTube is unofficial and can change without notice.
- Domains are not purchased. `liltra-music.vercel.app` is a vercel.app subdomain controlled by Vercel's namespace; buying `liltra.fm` or `liltra.app` and setting `NEXT_PUBLIC_SITE_URL` is the durable path.
