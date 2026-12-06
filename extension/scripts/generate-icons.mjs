import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../public/icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = (CRC_TABLE[(c ^ buf[i]) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0; // filter None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;
  const inset = size * 0.06;
  const stroke = Math.max(1.2, size * 0.085);

  const setPixel = (x, y, r, g, b, a) => {
    const idx = (y * size + x) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const cx = Math.min(Math.max(px, inset + radius), size - inset - radius);
      const cy = Math.min(Math.max(py, inset + radius), size - inset - radius);
      const dist = Math.hypot(px - cx, py - cy);

      if (dist > radius) {
        setPixel(x, y, 0, 0, 0, 0);
        continue;
      }

      // Dark slate background (#111318) with subtle border (#2e3440)
      let r = 17;
      let g = 19;
      let b = 24;
      if (dist > radius - Math.max(1, size * 0.05)) {
        r = 56;
        g = 64;
        b = 80;
      }

      // Minimalist crosshair/inspector frame in crisp cyan-blue (#38bdf8) + white center dot
      const nx = px / size;
      const ny = py / size;
      const onBoxEdge =
        nx >= 0.24 &&
        nx <= 0.76 &&
        ny >= 0.24 &&
        ny <= 0.76 &&
        (Math.abs(px - size * 0.24) < stroke * 0.65 ||
          Math.abs(px - size * 0.76) < stroke * 0.65 ||
          Math.abs(py - size * 0.24) < stroke * 0.65 ||
          Math.abs(py - size * 0.76) < stroke * 0.65);

      const inCenterGap =
        (Math.abs(nx - 0.5) < 0.12 && (ny < 0.3 || ny > 0.7)) ||
        (Math.abs(ny - 0.5) < 0.12 && (nx < 0.3 || nx > 0.7));

      const centerDot = Math.hypot(px - size * 0.5, py - size * 0.5) <= Math.max(1.2, size * 0.11);

      if (centerDot) {
        r = 248;
        g = 250;
        b = 252;
      } else if (onBoxEdge && !inCenterGap) {
        r = 139;
        g = 92;
        b = 246;
      }

      setPixel(x, y, r, g, b, 255);
    }
  }

  return encodePng(size, size, rgba);
}

await mkdir(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  await writeFile(path.join(outDir, `icon-${size}.png`), renderIcon(size));
}
console.log(`Generated PNG icons (16, 32, 48, 128) in ${outDir}`);
