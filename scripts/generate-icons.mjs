// Regenerates raster images from their SVG sources:
//   public/favicon.svg          -> public/favicon.ico, public/apple-touch-icon.png
//   src/assets/social-default.svg -> public/social/default.png (1200x630)
// Run after changing a source:  node scripts/generate-icons.mjs
// Uses sharp, which Astro already depends on for image processing.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = new URL('../', import.meta.url);
const svg = await readFile(new URL('public/favicon.svg', root));

/** Wraps one PNG image in a minimal ICO container (PNG-in-ICO). */
function pngToIco(png, size) {
	const header = Buffer.alloc(6 + 16);
	header.writeUInt16LE(0, 0); // reserved
	header.writeUInt16LE(1, 2); // type: icon
	header.writeUInt16LE(1, 4); // image count
	header.writeUInt8(size, 6); // width
	header.writeUInt8(size, 7); // height
	header.writeUInt8(0, 8); // palette size
	header.writeUInt8(0, 9); // reserved
	header.writeUInt16LE(1, 10); // colour planes
	header.writeUInt16LE(32, 12); // bits per pixel
	header.writeUInt32LE(png.length, 14); // image size
	header.writeUInt32LE(header.length, 18); // image offset
	return Buffer.concat([header, png]);
}

const png32 = await sharp(svg, { density: 300 }).resize(32, 32).png().toBuffer();
await writeFile(new URL('public/favicon.ico', root), pngToIco(png32, 32));

// Fill the rounded corners with the tile colour: iOS applies its own mask.
const png180 = await sharp(svg, { density: 600 }).resize(180, 180).flatten({ background: '#0d1117' }).png().toBuffer();
await writeFile(new URL('public/apple-touch-icon.png', root), png180);

const social = await readFile(new URL('src/assets/social-default.svg', root));
const png1200 = await sharp(social).resize(1200, 630).png({ compressionLevel: 9 }).toBuffer();
await writeFile(new URL('public/social/default.png', root), png1200);

console.log(
	'Wrote public/favicon.ico (32x32), public/apple-touch-icon.png (180x180) and public/social/default.png (1200x630).',
);
