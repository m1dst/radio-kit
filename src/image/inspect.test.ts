import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inspectRaster, stripMetadata } from './index.js';

// ── builders: structurally valid pictures, made by hand ─────────────────────────────────────────

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const cat = (...parts: (Uint8Array | number[])[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >>> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Uint8Array | number[] = []) => {
  const body = cat(ascii(type), data);
  return cat(be32(data.length), body, be32(crc32(body)));
};
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ihdr = (w: number, h: number) => chunk('IHDR', [...be32(w), ...be32(h), 8, 2, 0, 0, 0]);
const idat = (w: number, h: number) => chunk('IDAT', deflateSync(new Uint8Array((w * 3 + 1) * h)));
const png = (w = 4, h = 4, extra: Uint8Array[] = []) => cat(PNG_SIG, ihdr(w, h), ...extra, idat(w, h), chunk('IEND'));

const seg = (marker: number, data: Uint8Array | number[]) => cat([0xff, marker], be16(data.length + 2), data);
const JFIF = seg(0xe0, cat(ascii('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const DQT = seg(0xdb, [0, ...new Array(64).fill(1)]);
const sof = (w: number, h: number, m = 0xc0) => seg(m, [8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const DHT = seg(0xc4, [0, ...new Array(16).fill(0).map((_, i) => (i === 0 ? 1 : 0)), 0]);
const SOS = seg(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]);
const ENTROPY = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
const EOI = [0xff, 0xd9];
const jpeg = (w = 4, h = 4, extra: Uint8Array[] = []) => cat([0xff, 0xd8], JFIF, ...extra, DQT, sof(w, h), DHT, SOS, ENTROPY, EOI);

const riffChunk = (fourcc: string, data: Uint8Array | number[]) => cat(ascii(fourcc), le32(data.length), data, data.length % 2 ? [0] : []);
const riff = (...chunks: Uint8Array[]) => {
  const body = cat(ascii('WEBP'), ...chunks);
  return cat(ascii('RIFF'), le32(body.length), body);
};
const vp8 = (w: number, h: number) => riffChunk('VP8 ', [0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h), 1, 2, 3, 4]);
function le16(n: number) {
  return [n & 255, (n >>> 8) & 255];
}
const vp8l = (w: number, h: number) => {
  const bits = (w - 1) | ((h - 1) << 14);
  return riffChunk('VP8L', [0x2f, ...le32(bits >>> 0), 9, 9, 9]);
};
const vp8x = (flags: number, w: number, h: number) => riffChunk('VP8X', [flags, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);
const webp = (w = 4, h = 4) => riff(vp8(w, h));

const reason = (b: Uint8Array) => {
  const r = inspectRaster(b);
  return r.ok ? 'ok' : r.reason;
};

// ── inspectRaster ────────────────────────────────────────────────────────────────────────────────

describe('inspectRaster accepts single still pictures', () => {
  it('reads PNG, JPEG (baseline and progressive) and WebP (lossy, lossless) with their sizes', () => {
    expect(inspectRaster(png(256, 256))).toEqual({ ok: true, type: 'image/png', width: 256, height: 256 });
    expect(inspectRaster(png(4, 4, [chunk('sRGB', [0]), chunk('gAMA', be32(45455)), chunk('pHYs', [0, 0, 0, 1, 0, 0, 0, 1, 1])]))).toMatchObject({
      ok: true,
    });
    expect(inspectRaster(jpeg(64, 48))).toEqual({ ok: true, type: 'image/jpeg', width: 64, height: 48 });
    expect(inspectRaster(cat([0xff, 0xd8], DQT, sof(10, 20, 0xc2), DHT, SOS, ENTROPY, DHT, SOS, ENTROPY, EOI))).toMatchObject({ ok: true, width: 10 });
    expect(inspectRaster(webp(256, 256))).toEqual({ ok: true, type: 'image/webp', width: 256, height: 256 });
    expect(inspectRaster(riff(vp8l(64, 64)))).toEqual({ ok: true, type: 'image/webp', width: 64, height: 64 });
  });

  it('accepts the extended WebP form a browser writes for a picture with transparency, and nothing more', () => {
    expect(inspectRaster(riff(vp8x(0x10, 8, 8), riffChunk('ALPH', [0, 1, 2]), vp8(8, 8)))).toMatchObject({ ok: true, width: 8 });
    expect(reason(riff(vp8x(0x10, 8, 8), riffChunk('ALPH', [0]), vp8(9, 8)))).toMatch(/size/);
    expect(reason(riff(vp8x(0x18, 8, 8), riffChunk('ALPH', [0]), vp8(8, 8), riffChunk('EXIF', [1, 2])))).toMatch(/hidden details/);
    expect(reason(riff(vp8x(0x02, 8, 8), riffChunk('ANIM', [0, 0, 0, 0, 0, 0])))).toMatch(/animated/);
    expect(reason(riff(vp8x(0x20, 8, 8), riffChunk('ICCP', [1]), vp8(8, 8)))).toMatch(/hidden details/);
  });
});

describe('inspectRaster refuses anything else, each with its own reason', () => {
  it('refuses other formats by their content', () => {
    expect(reason(ascii('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatch(/SVG/);
    expect(reason(ascii('<!doctype html><html><script>alert(1)</script></html>'))).toBe('is not a PNG, JPEG or WebP picture');
    expect(reason(ascii('GIF89a\x01\x00\x01\x00'))).toBe('is not a PNG, JPEG or WebP picture');
    expect(reason(ascii('%PDF-1.7\n'))).toBe('is not a PNG, JPEG or WebP picture');
    expect(reason(new Uint8Array())).toBe('is not a PNG, JPEG or WebP picture');
  });

  it('PNG: refuses text, EXIF, time, animation and unknown chunks, bad CRCs, truncation and trailing bytes', () => {
    for (const t of ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']) expect(reason(png(4, 4, [chunk(t, ascii('Comment\0x'))])), t).toMatch(/hidden details/);
    expect(reason(png(4, 4, [chunk('acTL', [...be32(2), ...be32(0)])]))).toMatch(/animated/);
    expect(reason(png(4, 4, [chunk('zzZZ', [1])]))).toMatch(/unexpected/);
    const bad = png();
    bad[bad.length - 13] = bad[bad.length - 13]! ^ 1; // the last IDAT CRC's final byte
    expect(reason(bad)).toMatch(/damaged/);
    expect(reason(png().subarray(0, 40))).toMatch(/damaged/);
    expect(reason(cat(png(), ascii('<script>')))).toMatch(/after the picture/);
    expect(reason(cat(PNG_SIG, chunk('IEND')))).toMatch(/damaged/);
  });

  it('JPEG: refuses EXIF, XMP, ICC, comments and other APPn, truncation and trailing bytes', () => {
    const exif = seg(0xe1, cat(ascii('Exif\0\0'), ascii('MM\0*'), new Uint8Array(20)));
    expect(reason(jpeg(4, 4, [exif]))).toMatch(/hidden details/);
    expect(reason(jpeg(4, 4, [seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x/>'))]))).toMatch(/hidden details/);
    expect(reason(jpeg(4, 4, [seg(0xe2, ascii('ICC_PROFILE\0'))]))).toMatch(/hidden details/);
    expect(reason(jpeg(4, 4, [seg(0xfe, ascii('made with love'))]))).toMatch(/hidden details/);
    expect(reason(jpeg(4, 4, [seg(0xee, ascii('Adobe'))]))).toMatch(/hidden details/);
    expect(reason(cat([0xff, 0xd8], seg(0xe0, ascii('JFXX\0')), DQT, sof(4, 4), DHT, SOS, ENTROPY, EOI))).toMatch(/hidden details/);
    expect(reason(cat(jpeg(), ascii('PK\x03\x04payload')))).toMatch(/after the picture/);
    expect(reason(jpeg().subarray(0, 30))).toMatch(/damaged/);
    expect(reason(cat([0xff, 0xd8], JFIF, DQT, DHT, SOS, ENTROPY, EOI))).toMatch(/damaged/); // no frame header
    expect(reason(cat([0xff, 0xd8], DQT, sof(4, 4), sof(4, 4), DHT, SOS, ENTROPY, EOI))).toMatch(/damaged/); // two frames
    expect(reason(cat([0xff, 0xd8], DQT, sof(4, 4, 0xc3), DHT, SOS, ENTROPY, EOI))).toMatch(/unexpected/); // lossless SOF3
  });

  it('WebP: refuses a wrong RIFF size, extra chunks, metadata and unknown chunks', () => {
    const w = webp();
    const wrong = w.slice();
    wrong[4] = (wrong[4]! + 2) & 255;
    expect(reason(wrong)).toMatch(/damaged/);
    expect(reason(riff(vp8(4, 4), riffChunk('EXIF', [1, 2, 3, 4])))).toMatch(/hidden details/);
    expect(reason(riff(vp8(4, 4), riffChunk('XMP ', ascii('<x/>'))))).toMatch(/hidden details/);
    expect(reason(riff(vp8(4, 4), vp8(4, 4)))).toMatch(/unexpected/);
    expect(reason(riff(riffChunk('ABCD', [1])))).toMatch(/unexpected/);
    expect(reason(cat(w, [0, 0]))).toMatch(/damaged|after the picture/);
    expect(reason(riff(riffChunk('VP8 ', [0x11, 0x02, 0x00, 0x9d, 0x01, 0x2a, 4, 0, 4, 0])))).toMatch(/damaged/); // not a key frame
  });

  it('returns quickly on random bytes', () => {
    const noise = new Uint8Array(64 * 1024);
    let s = 12345;
    for (let i = 0; i < noise.length; i++) noise[i] = (s = (s * 1103515245 + 12345) & 0x7fffffff) & 255;
    for (const head of [PNG_SIG, [0xff, 0xd8, 0xff], [...ascii('RIFF'), ...le32(noise.length - 8), ...ascii('WEBP')]]) {
      const b = noise.slice();
      b.set(head);
      const t = performance.now();
      expect(inspectRaster(b).ok).toBe(false);
      expect(performance.now() - t).toBeLessThan(50);
    }
  });
});

// ── stripMetadata ────────────────────────────────────────────────────────────────────────────────

describe('stripMetadata removes what inspectRaster refuses, keeping the pixels', () => {
  it('JPEG: drops APP1–APP15, COM and trailing bytes; the result passes', () => {
    const exif = seg(0xe1, cat(ascii('Exif\0\0'), new Uint8Array(30)));
    const dirty = cat(jpeg(4, 4, [exif, seg(0xe2, ascii('ICC_PROFILE\0')), seg(0xfe, ascii('hi'))]), ascii('tail'));
    const clean = stripMetadata(dirty);
    expect(clean && inspectRaster(clean)).toMatchObject({ ok: true, width: 4 });
    expect(clean).toEqual(jpeg());
  });

  it('PNG: drops ancillary chunks that are not allowed and anything after IEND', () => {
    const dirty = cat(png(4, 4, [chunk('tEXt', ascii('Author\0me')), chunk('eXIf', [1, 2]), chunk('iCCP', ascii('p\0\0x'))]), [1, 2, 3]);
    const clean = stripMetadata(dirty);
    expect(clean).toEqual(png());
  });

  it('WebP: drops EXIF, XMP and ICCP and clears their flags; an animation stays refused', () => {
    const dirty = riff(
      vp8x(0x10 | 0x20 | 0x08 | 0x04, 8, 8),
      riffChunk('ICCP', [1]),
      riffChunk('ALPH', [0]),
      vp8(8, 8),
      riffChunk('EXIF', [1]),
      riffChunk('XMP ', [1]),
    );
    const clean = stripMetadata(dirty);
    expect(clean).toEqual(riff(vp8x(0x10, 8, 8), riffChunk('ALPH', [0]), vp8(8, 8)));
    expect(stripMetadata(riff(vp8(4, 4), riffChunk('EXIF', [9])))).toEqual(webp());
    expect(stripMetadata(riff(vp8x(0x02, 8, 8), riffChunk('ANIM', [0, 0, 0, 0, 0, 0])))).toBeNull();
  });

  it('returns null for anything that is not a picture it can clean', () => {
    expect(stripMetadata(ascii('<svg/>'))).toBeNull();
    expect(stripMetadata(png(4, 4, [chunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0])]))).toBeNull();
    expect(stripMetadata(jpeg().subarray(0, 20))).toBeNull();
  });
});

describe("a browser's real canvas output", () => {
  const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../fixtures/image/${name}`, import.meta.url)));

  it('carries a colour profile, which is refused, and passes once stripped', () => {
    for (const name of ['chrome-opaque.jpg', 'chrome-alpha.jpg', 'chrome-opaque.webp', 'chrome-alpha.webp']) {
      const raw = fixture(name);
      expect(inspectRaster(raw), name).toMatchObject({ ok: false, reason: expect.stringMatching(/hidden details/) });
      const clean = stripMetadata(raw);
      expect(clean && inspectRaster(clean), name).toMatchObject({ ok: true, width: 256, height: 256 });
      expect(clean!.length, name).toBeLessThan(raw.length);
    }
  });
});
