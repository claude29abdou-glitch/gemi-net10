import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(projectRoot, 'assets', 'gemi-icon-source.jpg');
const publicDir = path.join(projectRoot, 'public');
const launcherIcon = path.join(projectRoot, 'launcher', 'GEMI.ico');
const outputIcon = process.argv[2] ? path.resolve(process.argv[2]) : launcherIcon;

// The supplied picture is a landscape composition. Isolate its centered app tile
// and mask only the white canvas around the rounded border.
const crop = { left: 855, top: 248, width: 1042, height: 1042 };
const tileMask = Buffer.from(`<svg width="1042" height="1042"><rect x="17" y="17" width="1008" height="1008" rx="206" fill="white"/></svg>`);
const icon = await sharp(source)
  .extract(crop)
  .ensureAlpha()
  .composite([{ input: tileMask, blend: 'dest-in' }])
  .png()
  .toBuffer();

async function resizedPng(size) {
  return sharp(icon).resize(size, size, { fit: 'fill' }).png().toBuffer();
}

await fs.mkdir(publicDir, { recursive: true });
await fs.writeFile(path.join(publicDir, 'gemi-icon.png'), await resizedPng(512));
await fs.writeFile(path.join(publicDir, 'gemi-icon-32.png'), await resizedPng(32));
await fs.writeFile(path.join(publicDir, 'gemi-icon-180.png'), await resizedPng(180));

const sizes = [16, 24, 32, 48, 64, 128, 256];
const frames = await Promise.all(sizes.map(resizedPng));
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let frameOffset = header.length;

for (let index = 0; index < sizes.length; index += 1) {
  const entry = 6 + index * 16;
  header[entry] = sizes[index] === 256 ? 0 : sizes[index];
  header[entry + 1] = sizes[index] === 256 ? 0 : sizes[index];
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(frames[index].length, entry + 8);
  header.writeUInt32LE(frameOffset, entry + 12);
  frameOffset += frames[index].length;
}

const ico = Buffer.concat([header, ...frames]);
await fs.mkdir(path.dirname(launcherIcon), { recursive: true });
await fs.writeFile(launcherIcon, ico);
if (outputIcon !== launcherIcon) {
  await fs.mkdir(path.dirname(outputIcon), { recursive: true });
  await fs.writeFile(outputIcon, ico);
}
console.log(`Created app icons from ${source}`);
console.log(`Windows icon: ${outputIcon}`);
