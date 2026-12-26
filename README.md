# YouTube Ultra

Ad-free music-first web app. Songs play **audio only** by default; a single toggle in the player turns video on (or off) without losing your place. Synced lyrics come from LRCLIB for every track it can match. Installable as a home-screen app (PWA) and laid out for phone, tablet and desktop.

Built as the web sibling of the native "YT Only" iOS app in `../harvest-lab`: same InnerTube playback findings, wrapped in a responsive Next.js shell.

## What it does

- **Home** — "Just listen." hero with one-tap *Play music*, plus shelves: Today's hits, Fresh drops, Low light lo-fi, Throwback anthems, Slow and acoustic, Party starters, Trending on YouTube.
- **Search** — songs grid + videos list, filter tabs (Everything / Songs / Videos), mood chips when empty.
- **Liked / Recent** — stored on the device (localStorage); no account needed.
- **Player** — spinning record artwork in audio mode, 16:9 video in video mode, Audio/Video segmented switch, seek bar, shuffle, repeat, like, Picture-in-Picture (video mode, where the browser supports it), Media Session lock-screen/OS controls, next/previous.
- **Lyrics** — time-synced lines auto-scroll and highlight; tap a line to seek. Falls back to plain lyrics, then a clear "no lyrics" note.
- **PWA** — manifest, icons, minimal service worker (network-first navigation, cached static assets), `viewport-fit=cover` + safe-area padding, installable to the home screen.

## Architecture

```
Browser ──► /  /search  /liked  /recent   (Next.js App Router, server components + client player)
   │
   ├─ /api/player?v=ID   → resolvePlayer() : IOS_PRODUCER InnerTube player → audio-only AAC URL + HLS master URL
   │                        getLyrics()     : LRCLIB search → { synced[], plain, source }
   ├─ /api/stream?t=…    → signed relay of the audio-only MP4 (Range passthrough, re-resolves once on 403/410)
   └─ /api/hls?t=…       → signed relay of HLS master/variant playlists (URLs rewritten to /api/hls) and TS segments
```

- **Why a server proxy?** youtubei.googleapis.com rejects cross-origin browser preflights, and googlevideo.com sends no `Access-Control-Allow-Origin`. Tokens are HMAC-SHA256 signed (`src/lib/token.ts`) and restricted to `https://*.googlevideo.com`; the browser never talks to YouTube directly.
- **Audio-only path** uses the adaptive AAC (`mp4a`, ~128 kbps) format with a native `<audio>` element, so there is no video download and no video element on screen.
- **Video path** uses the HLS master from `IOS_PRODUCER` (the only InnerTube client found to serve full-range media without a BotGuard token) via `hls.js` (MSE) or native HLS on Safari.
- **Lyrics** come from LRCLIB queried server-side with a cascade (track+artist → track → free text), scored on synced/plain/instrumental + duration proximity.

### Key files

| Path | Role |
| --- | --- |
| `src/lib/innertube.ts` | Client definitions (ANDROID_VR, IOS_PRODUCER, IOS), feed parser, search, `resolvePlayer` |
| `src/lib/lyrics.ts` | LRCLIB lookup and scoring |
| `src/lib/music.ts` | Title cleaning, `parseLrc`, `formatTime`, song heuristics |
| `src/lib/shelves.ts` | Home shelf definitions and filtering |
| `src/lib/token.ts` | Signed stream/HLS tokens and upstream allow-list |
| `src/lib/upstream.ts` | Header passthrough and m3u8 rewriting |
| `src/app/api/{player,stream,hls}/route.ts` | API routes |
| `src/components/PlayerProvider.tsx` | Queue, audio/video engine, mode switching, Media Session, liked/recent |
| `src/components/NowPlaying.tsx` | Player pane (desktop aside / mobile sheet), lyrics, PiP |
| `src/components/{Shell,MiniPlayer,SearchBox,TrackCards,LibraryViews,SearchViews}.tsx` | App chrome and page widgets |
| `src/app/globals.css` | Design tokens and all layout (Hallmark stamp on line 1) |
| `public/{manifest.webmanifest,sw.js,icons/*}` | PWA assets (`scripts/gen-icons.mjs` regenerates icons) |

## Local development

```bash
npm install
printf 'ULTRA_SECRET=%s\n' "$(openssl rand -hex 32)" > .env.local   # required; any ≥16-char random string
npm run dev            # http://localhost:3000
npm run build && npm run start
npm run typecheck
```

`ULTRA_SECRET` signs stream tokens. In production it is mandatory (the app throws without it); a known dev-only fallback exists solely for `NODE_ENV !== "production"`. Never commit `.env.local`.

## Deploying to Vercel

```bash
vercel link --yes --project youtube-ultra
printf '%s' "<secret>" | vercel env add ULTRA_SECRET production
vercel --prod
```

Set `NEXT_PUBLIC_SITE_URL` to the final URL if you want canonical Open Graph metadata (optional).

Optional: `YOUTUBE_COOKIE` (a `Cookie` header value from a signed-in youtube.com session) is attached only to InnerTube `/player` requests. See the bot-check limitation below.

Live: https://youtube-ultra-ten.vercel.app · Source: https://github.com/ggogogohub/youtube-ultra

## Notes and limits

- **YouTube sign-in check (open limitation, observed 2026-12-26).** YouTube's InnerTube `/player` now answers `LOGIN_REQUIRED` ("Sign in to confirm you're not a bot") to anonymous requests for nearly every video — from Vercel (all regions tried, Node and Edge runtimes), from this development machine, and with every client tried (IOS_PRODUCER, IOS, ANDROID_VR, WEB, MWEB, WEB_EMBEDDED_PLAYER, TVHTML5, TVHTML5_SIMPLY_EMBEDDED_PLAYER, ANDROID), every public API key, three YouTube hosts, and a BotGuard WebPO token bound to the request's visitor data. Only allow-listed videos (e.g. `dQw4w9WgXcQ`) resolve anonymously. When it happens the app returns HTTP 502 and the player shows "YouTube is asking for a sign-in check from this network right now. Try another song." — nothing is faked or bypassed. Escape hatch for an operator: set `YOUTUBE_COOKIE` in the server environment to a signed-in session's cookie header; it is sent only on `/player` calls. Search, shelves and the home feed still work anonymously.
- Uses YouTube's unofficial InnerTube endpoints; they can change without notice. If playback starts failing for everything, `resolvePlayer` in `src/lib/innertube.ts` is the place to update clients/context.
- Video mode needs an HLS stream; if a video has none, the player stays in audio mode and says so.
- Lyrics depend on LRCLIB's catalogue: instrumental tracks and very new or obscure releases may have no lyrics. The player says so instead of faking them.
- The relay proxies media through Vercel Functions; check your plan's bandwidth and function-duration limits before heavy use. Segments are returned with `Cache-Control: private, max-age=3600, immutable`.
- No login, no downloads, no playlists beyond Liked/Recent (device-local).
- Picture-in-Picture requires a browser that supports the API and a playing video.

## Verification

- Server routes checked against the local production build: `/api/player` (audio + HLS + synced lyrics), `/api/stream` (206 for `bytes=0-1023`, far range at 3 MB, full 3.4 MB open range), `/api/hls` (master and variant playlists fully rewritten, zero raw googlevideo URLs, segments relayed as `video/mp2t`), invalid token/id → 400.
- Browser flows checked in Chrome (desktop 1440×900, tablet 820×1180, phone 390×844): audio-only play with spinning record and live lyrics, toggle to video and back preserving position, synced lyric highlight + click-to-seek, search, like → Liked, Recent, mini player open/close, next/previous, pause/resume, client-side navigation keeps audio playing. Screenshots under `build/screens/` (git-ignored).
- `npx tsc --noEmit` clean; `next build` clean; Hallmark sloplint on `globals.css`: 0 FAIL (spacing-scale reflexes waived).
- Live deployment (https://youtube-ultra-ten.vercel.app, 2026-12-26): `/` 200, `/search?q=the+weeknd` 200, `/liked` 200, `/manifest.webmanifest` 200; `/api/player?v=dQw4w9WgXcQ` 200 → audio + HLS + 46 synced lyric lines; `/api/stream` Range `0-1023` → 206 `audio/mp4` `bytes 0-1023/3449447`; `/api/hls` master 200 with every URI rewritten to `/api/hls?t=…` (0 raw googlevideo URLs); other videos → 502 with the sign-in-check message, confirmed in the live page notice.
