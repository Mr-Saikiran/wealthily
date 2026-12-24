// Builds the app icon and splash sources in assets/ from the logo mark in img/icon.svg.
// CI turns these into every Android and iOS size with @capacitor/assets.
//   node scripts/make-icons.mjs
import sharp from 'sharp';
import { readFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const TILE = '#0f3d2e';
const SPLASH = '#04181c';

// The mark (chart line and coin) without its rounded tile, so each output picks its own background.
const svg = await readFile(join(root, 'img', 'icon.svg'), 'utf8');
const mark = svg.replace(/<rect[^>]*\/>/, '');
const markPng = (size) => sharp(Buffer.from(mark)).resize(size, size).png().toBuffer();
const square = (size, fill) => sharp(Buffer.from(`<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'><rect width='${size}' height='${size}' fill='${fill}'/></svg>`));
const centred = async (size, inner, fill) => {
  const o = Math.round((size - inner) / 2);
  return (fill ? square(size, fill) : sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }))
    .composite([{ input: await markPng(inner), left: o, top: o }]).png();
};

const splash = (await square(2732, SPLASH).composite([
  { input: await sharp(Buffer.from(svg)).resize(640, 640).png().toBuffer(), left: 1046, top: 920 },
  { input: Buffer.from(`<svg xmlns='http://www.w3.org/2000/svg' width='2732' height='200'><text x='1366' y='140' text-anchor='middle' font-family='Helvetica, Arial, sans-serif' font-weight='700' font-size='120' fill='#e4f6f8'>Wealthily</text></svg>`), left: 0, top: 1640 },
]).png().toBuffer());

const out = [
  ['icon-only.png', await centred(1024, 1024, TILE)],
  ['icon-foreground.png', await centred(1024, 640, null)],
  ['icon-background.png', square(1024, TILE).png()],
  ['splash.png', sharp(splash)],
  ['splash-dark.png', sharp(splash)],
];
await mkdir(assets, { recursive: true });
for (const [name, image] of out) { await image.toFile(join(assets, name)); console.log('assets/' + name); }
