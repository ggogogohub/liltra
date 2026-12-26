import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const out = path.resolve("public/icons");
await mkdir(out, { recursive: true });

const svg = (rounded) => `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="#0c0a09"/>
  <circle cx="256" cy="256" r="164" fill="#ff6a3d"/>
  <path d="M220 168v176l150-88z" fill="#f5efe6"/>
  <circle cx="256" cy="256" r="14" fill="#0c0a09"/>
</svg>`;

const targets = [
  { file: "icon-192.png", size: 192, rounded: true },
  { file: "icon-512.png", size: 512, rounded: true },
  { file: "maskable-512.png", size: 512, rounded: false },
  { file: "apple-touch-icon.png", size: 180, rounded: false },
];

for (const t of targets) {
  await sharp(Buffer.from(svg(t.rounded))).resize(t.size, t.size).png().toFile(path.join(out, t.file));
  console.log(`wrote ${path.join(out, t.file)}`);
}
