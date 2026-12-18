// Gera os ícones PNG do app (sem dependências): círculo laranja com uma rota em "S" e ponto de chegada.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };

// curva da rota (pontos em 0..1)
const path = [];
for (let i = 0; i <= 60; i++) { const t = i / 60; path.push([0.26 + 0.48 * t, 0.72 - 0.44 * t + 0.13 * Math.sin(t * Math.PI * 2)]); }
const segDist = (px, py, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)); };

function png(size, { full = false } = {}) {
  const S = 4, raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const u = (x + (sx + 0.5) / S) / size, v = (y + (sy + 0.5) / S) / size;
        if (!full && Math.hypot(u - 0.5, v - 0.5) > 0.48) continue;
        const sc = full ? 0.78 : 1, cu = 0.5 + (u - 0.5) / sc, cv = 0.5 + (v - 0.5) / sc;
        const t = (u + v) / 2;
        let cr = 251 + (234 - 251) * t, cg = 146 + (88 - 146) * t, cb = 60 + (12 - 60) * t;
        let d = Infinity; for (let i = 1; i < path.length; i++) d = Math.min(d, segDist(cu, cv, path[i - 1], path[i]));
        if (d < 0.055) { cr = 255; cg = 255; cb = 255; }
        if (Math.hypot(cu - 0.26, cv - 0.72) < 0.075) { cr = 34; cg = 197; cb = 94; }
        if (Math.hypot(cu - 0.74, cv - 0.28) < 0.085) { cr = 17; cg = 24; cb = 39; }
        r += cr; g += cg; b += cb; a += 255;
      }
      const n = S * S, o = y * (size * 4 + 1) + 1 + x * 4, cov = a / 255;
      raw[o] = cov ? r / cov : 0; raw[o + 1] = cov ? g / cov : 0; raw[o + 2] = cov ? b / cov : 0; raw[o + 3] = a / n;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const out = (f, buf) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, buf); };
out('public/icons/icon-192.png', png(192));
out('public/icons/icon-512.png', png(512));
out('public/icons/maskable-512.png', png(512, { full: true }));
out('public/icons/apple-touch-icon.png', png(180, { full: true }));
out('public/favicon.png', png(64));
console.log('ícones ok');
