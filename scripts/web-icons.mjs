// Generates the web app (PWA) icons in public/icons from the same art as the Android and desktop icons.
//   node scripts/web-icons.mjs
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const OUT = 'public/icons';
const PAPER = '#FDFBF7';
mkdirSync(OUT, { recursive: true });

const full = 'assets/icon-1024.png'; // rounded square, transparent corners
const fg = 'assets/icon-foreground-1024.png'; // Pomo alone, inside the adaptive-icon safe zone

/** Pomo on paper, zoomed so it fills `fill` of the square (the foreground art fills about 2/3 at zoom 1). */
async function onPaper(size, zoom, file) {
  const big = Math.round(size * zoom);
  const art = await sharp(fg).resize(big, big).toBuffer();
  const off = Math.round((big - size) / 2);
  const cropped = zoom >= 1 ? await sharp(art).extract({ left: off, top: off, width: size, height: size }).toBuffer() : art;
  await sharp({ create: { width: size, height: size, channels: 4, background: PAPER } })
    .composite([{ input: cropped, gravity: 'center' }])
    .flatten({ background: PAPER })
    .png()
    .toFile(`${OUT}/${file}`);
}

await sharp(full).resize(192, 192).png().toFile(`${OUT}/icon-192.png`);
await sharp(full).resize(512, 512).png().toFile(`${OUT}/icon-512.png`);
await sharp(full).resize(64, 64).png().toFile(`${OUT}/favicon-64.png`);
// Maskable: launchers crop to a circle or squircle; the art already sits inside the 80% safe zone.
await onPaper(512, 1, 'maskable-512.png');
await onPaper(192, 1, 'maskable-192.png');
// iOS rounds the corners itself and fills transparency with black, so this one is opaque and a bit closer.
await onPaper(180, 1.2, 'apple-touch-icon.png');

// Android status-bar badge: a white silhouette (same path as res/drawable/ic_stat_pomo.xml).
const badge = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><path fill="#fff" d="M12,6.2c4.4,0 8,3.3 8,7.6S16.4,21.5 12,21.5 4,18.1 4,13.8 7.6,6.2 12,6.2zM11.2,2.5h1.6v3.2h-1.6zM12,5.6l3.8,-1.4 -1.2,2.4 2.6,0.6 -3.4,1.1zM12,5.6L8.2,4.2l1.2,2.4 -2.6,0.6 3.4,1.1z"/></svg>`;
await sharp(Buffer.from(badge)).png().toFile(`${OUT}/badge-96.png`);

console.log(`web icons written to ${OUT}`);
