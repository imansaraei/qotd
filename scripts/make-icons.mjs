// Writes the app icons: a white heart on the accent colour, using only Node built-ins.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const BACKGROUND = [0xc2, 0x41, 0x0c];
const FOREGROUND = [0xff, 0xff, 0xff];
const SAMPLES = 4; // supersampling per axis, for smooth edges

// Classic implicit heart curve; the heart spans roughly x ∈ [-1.14, 1.14], y ∈ [-1, 1.25].
const inHeart = (x, y) => (x * x + y * y - 1) ** 3 - x * x * y ** 3 <= 0;

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size) {
  const stride = size * 3 + 1;
  const pixels = Buffer.alloc(stride * size);
  for (let py = 0; py < size; py++) {
    pixels[py * stride] = 0; // filter type: none
    for (let px = 0; px < size; px++) {
      let covered = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          // Scale 4 keeps the heart inside the maskable safe zone (centre 80%).
          const x = ((px + (sx + 0.5) / SAMPLES) / size - 0.5) * 4;
          const y = (0.5 - (py + (sy + 0.5) / SAMPLES) / size) * 4 + 0.125;
          if (inHeart(x, y)) covered++;
        }
      }
      const t = covered / (SAMPLES * SAMPLES);
      const colour = BACKGROUND.map((b, i) => Math.round(b + (FOREGROUND[i] - b) * t));
      pixels.set(colour, py * stride + 1 + px * 3);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
for (const [file, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(`public/icons/${file}`, png(size));
  console.log(`public/icons/${file}`);
}
