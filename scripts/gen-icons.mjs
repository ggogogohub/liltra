import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const out = path.resolve("public/icons");
await mkdir(out, { recursive: true });

// Liltra mark: a pearl open ring (the record / aperture) cradling a coral wave (the lilt).
const DEFS = `
  <defs>
    <radialGradient id="bg" cx="28%" cy="18%" r="95%">
      <stop offset="0" stop-color="#2a2a35"/>
      <stop offset="0.5" stop-color="#101016"/>
      <stop offset="1" stop-color="#070709"/>
    </radialGradient>
    <linearGradient id="wave" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#FFA36B"/>
      <stop offset="0.55" stop-color="#FF6B4A"/>
      <stop offset="1" stop-color="#FF437E"/>
    </linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.96"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0.55"/>
    </linearGradient>
  </defs>`;

const MARK = `
  <path d="M 392 172 A 168 168 0 1 0 392 340" fill="none" stroke="url(#ring)" stroke-width="18" stroke-linecap="round"/>
  <path d="M 150 272 C 186 194 232 194 264 256 C 296 318 342 318 376 240" fill="none" stroke="url(#wave)" stroke-width="44" stroke-linecap="round"/>
  <circle cx="376" cy="240" r="14" fill="#FFF4EC"/>`;

function iconSvg({ rounded, scale }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    ${DEFS}
    <rect width="512" height="512" rx="${rounded ? 116 : 0}" fill="url(#bg)"/>
    <rect x="2" y="2" width="508" height="508" rx="${rounded ? 114 : 0}" fill="none" stroke="#ffffff" stroke-opacity="0.10" stroke-width="4"/>
    <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${MARK}</g>
  </svg>`;
}

// Social card: 1200x630, same mark and palette, wordmark set in the system grotesk.
const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  ${DEFS}
  <defs>
    <radialGradient id="glow" cx="22%" cy="30%" r="70%">
      <stop offset="0" stop-color="#FF6B4A" stop-opacity="0.20"/>
      <stop offset="1" stop-color="#FF6B4A" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="85%" cy="90%" r="60%">
      <stop offset="0" stop-color="#FF437E" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#FF437E" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="#08080A"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect width="1200" height="630" fill="url(#glow2)"/>
  <g transform="translate(96 180) scale(0.53)">${iconSvgRaw()}</g>
  <text x="430" y="348" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-size="132" font-weight="700" letter-spacing="-4" fill="#F5F2EC">Liltra</text>
  <text x="436" y="416" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-size="34" font-weight="400" fill="#A9A5AD">Just listen. Lyrics, video and no interruptions.</text>
  <text x="436" y="500" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-size="24" font-weight="600" letter-spacing="4" fill="#FF6B4A">MUSIC, LIGHT AS AIR</text>
</svg>`;

function iconSvgRaw() {
  return `<rect width="512" height="512" rx="116" fill="url(#bg)"/>
    <rect x="2" y="2" width="508" height="508" rx="114" fill="none" stroke="#ffffff" stroke-opacity="0.10" stroke-width="4"/>
    ${MARK}`;
}

const targets = [
  { file: "favicon-32.png", size: 32, rounded: true, scale: 1.08 },
  { file: "icon-192.png", size: 192, rounded: true, scale: 0.98 },
  { file: "icon-512.png", size: 512, rounded: true, scale: 0.98 },
  { file: "maskable-512.png", size: 512, rounded: false, scale: 0.78 },
  { file: "apple-touch-icon.png", size: 180, rounded: false, scale: 0.84 },
];

for (const t of targets) {
  const png = await sharp(Buffer.from(iconSvg(t))).resize(t.size, t.size).png({ compressionLevel: 9 }).toBuffer();
  await sharp(png).toFile(path.join(out, t.file));
  console.log(`wrote public/icons/${t.file}`);
}

await sharp(Buffer.from(ogSvg)).png({ compressionLevel: 9 }).toFile(path.resolve("public/og.png"));
console.log("wrote public/og.png");
