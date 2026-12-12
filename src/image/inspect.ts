/**
 * Raster picture checks (Worked All 027 research R3). `inspectRaster` walks the whole container of a
 * PNG, JPEG or WebP file, never decoding pixels, and accepts it only when it is a single still
 * picture with nothing else in it: no EXIF, XMP, text, comments or colour profiles (which can
 * carry the camera, the date or the place a photo was taken), no animation, no unknown parts and no
 * bytes after the end. `stripMetadata` removes the parts `inspectRaster` refuses as hidden details,
 * so a browser can clean its own encoder's output before sending it.
 *
 * Every walk is a single forward pass in which each length is checked against the bytes left, so
 * the work is bounded by the file's size whatever its content.
 */

export const RASTER_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type RasterType = (typeof RASTER_TYPES)[number];
export type RasterCheck = { ok: true; type: RasterType; width: number; height: number } | { ok: false; reason: string };

const NOT_RASTER = 'is not a PNG, JPEG or WebP picture';
const SVG = 'is an SVG drawing; only PNG, JPEG or WebP pictures are accepted';
const DAMAGED = 'is damaged or incomplete';
const HIDDEN = 'carries hidden details (such as the camera, date or location); save it again from the editor';
const ANIMATED = 'is animated; only a still picture is accepted';
const TRAILING = 'has extra data after the picture';
const unexpected = (what: string) => `has unexpected content (${what})`;

type Fail = { ok: false; reason: string };
const fail = (reason: string): Fail => ({ ok: false, reason });

/** A part of a container: its byte range and what the policy makes of it. */
interface Part {
  name: string;
  start: number;
  end: number;
  verdict: 'keep' | 'hidden' | 'animated' | 'unexpected';
}

interface Walk {
  type: RasterType;
  parts: Part[];
  /** Where the picture ends; bytes after it are trailing. */
  end: number;
  width: number;
  height: number;
  /** A size or ordering problem found after the walk (reported after the parts' verdicts). */
  problem?: string;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const be16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const be32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const le16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const le32 = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function sniff(b: Uint8Array): RasterType | null {
  if (b.length >= 8 && PNG_SIG.every((x, i) => b[i] === x)) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

function looksLikeSvg(b: Uint8Array): boolean {
  const head = new TextDecoder()
    .decode(b.subarray(0, 512))
    .replace(/^\u{FEFF}/u, '')
    .trimStart()
    .toLowerCase();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')) || head.startsWith('<!doctype svg');
}

// ── PNG ──────────────────────────────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array, from: number, to: number): number {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = CRC_TABLE[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'pHYs']);
const PNG_HIDDEN = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'iCCP']);
const PNG_ANIMATED = new Set(['acTL', 'fcTL', 'fdAT']);

function walkPng(b: Uint8Array): Walk | Fail {
  const parts: Part[] = [];
  let pos = 8;
  let width = 0;
  let height = 0;
  let idat = false;
  for (;;) {
    if (pos + 12 > b.length) return fail(DAMAGED);
    const len = be32(b, pos);
    if (len > b.length - pos - 12) return fail(DAMAGED);
    const name = ascii(b, pos + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(name)) return fail(DAMAGED);
    const end = pos + 12 + len;
    if (crc32(b, pos + 4, end - 4) !== be32(b, end - 4)) return fail(DAMAGED);
    if (parts.length === 0) {
      if (name !== 'IHDR' || len !== 13) return fail(DAMAGED);
      width = be32(b, pos + 8);
      height = be32(b, pos + 12);
    } else if (name === 'IHDR') return fail(DAMAGED);
    if (name === 'IDAT') idat = true;
    const verdict = PNG_KEEP.has(name) ? 'keep' : PNG_HIDDEN.has(name) ? 'hidden' : PNG_ANIMATED.has(name) ? 'animated' : 'unexpected';
    parts.push({ name, start: pos, end, verdict });
    pos = end;
    if (name === 'IEND') break;
  }
  if (!idat || width === 0 || height === 0) return fail(DAMAGED);
  return { type: 'image/png', parts, end: pos, width, height };
}

// ── JPEG ─────────────────────────────────────────────────────────────────────────────────────────

const SOF = new Set([0xc0, 0xc1, 0xc2]);
/** Every frame header, including the kinds (lossless, hierarchical, arithmetic) refused as unexpected. */
const ANY_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const JPEG_KEEP = new Set([0xc4, 0xdb, 0xdd, 0xda, ...SOF]);

function walkJpeg(b: Uint8Array): Walk | Fail {
  const parts: Part[] = [{ name: 'SOI', start: 0, end: 2, verdict: 'keep' }];
  let pos = 2;
  let width = 0;
  let height = 0;
  let frames = 0;
  let scans = 0;
  let problem: string | undefined;
  for (;;) {
    if (pos >= b.length || b[pos] !== 0xff) return fail(DAMAGED);
    const start = pos;
    while (pos < b.length && b[pos] === 0xff) pos++; // fill bytes
    if (pos >= b.length) return fail(DAMAGED);
    const m = b[pos]!;
    pos++;
    if (m === 0xd9) {
      parts.push({ name: 'EOI', start, end: pos, verdict: 'keep' });
      break;
    }
    if (m === 0x00 || m === 0x01 || m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) return fail(DAMAGED);
    if (pos + 2 > b.length) return fail(DAMAGED);
    const len = be16(b, pos);
    if (len < 2 || pos + len > b.length) return fail(DAMAGED);
    let end = pos + len;
    const name = `FF${m.toString(16).toUpperCase()}`;
    let verdict: Part['verdict'];
    if (m === 0xe0) verdict = len >= 7 && ascii(b, pos + 2, 5) === 'JFIF\0' ? 'keep' : 'hidden';
    else if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) verdict = 'hidden';
    else verdict = JPEG_KEEP.has(m) ? 'keep' : 'unexpected';
    if (ANY_SOF.has(m)) {
      frames++;
      if (len < 8 || scans > 0) return fail(DAMAGED);
      height = be16(b, pos + 3);
      width = be16(b, pos + 5);
    }
    if (m === 0xda) {
      scans++;
      if (frames !== 1) return fail(DAMAGED);
      // Entropy-coded data runs to the next marker that isn't a stuffed 0xFF00 or a restart marker.
      while (end < b.length) {
        if (b[end] === 0xff) {
          const next = b[end + 1];
          if (next === undefined) return fail(DAMAGED);
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
            end += 2;
            continue;
          }
          break;
        }
        end++;
      }
      if (end >= b.length) return fail(DAMAGED);
    }
    parts.push({ name, start, end, verdict });
    pos = end;
  }
  if (frames !== 1 || scans === 0 || width === 0 || height === 0) problem = DAMAGED;
  return { type: 'image/jpeg', parts, end: pos, width, height, ...(problem ? { problem } : {}) };
}

// ── WebP ─────────────────────────────────────────────────────────────────────────────────────────

const WEBP_HIDDEN = new Set(['EXIF', 'XMP ', 'ICCP']);
const WEBP_ANIMATED = new Set(['ANIM', 'ANMF']);
const FLAG_ANIM = 0x02;
const FLAG_XMP = 0x04;
const FLAG_EXIF = 0x08;
const FLAG_ICC = 0x20;
const FLAG_RESERVED = 0xc1;

/** The bitstream's size, or null when the chunk isn't a well-formed key frame. */
function bitstreamSize(b: Uint8Array, p: Part): { width: number; height: number } | null {
  const at = p.start + 8;
  const len = le32(b, p.start + 4);
  if (p.name === 'VP8 ') {
    if (len < 10 || (b[at]! & 1) !== 0 || b[at + 3] !== 0x9d || b[at + 4] !== 0x01 || b[at + 5] !== 0x2a) return null;
    return { width: le16(b, at + 6) & 0x3fff, height: le16(b, at + 8) & 0x3fff };
  }
  if (len < 5 || b[at] !== 0x2f) return null;
  const bits = le32(b, at + 1);
  if (bits >>> 29 !== 0) return null;
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

function walkWebp(b: Uint8Array): Walk | Fail {
  const total = le32(b, 4) + 8;
  if (total > b.length || total < 20) return fail(DAMAGED);
  const parts: Part[] = [];
  let pos = 12;
  while (pos < total) {
    if (pos + 8 > total) return fail(DAMAGED);
    const name = ascii(b, pos, 4);
    const len = le32(b, pos + 4);
    if (len > total - pos - 8) return fail(DAMAGED);
    const end = pos + 8 + len + (len & 1);
    if (end > total) return fail(DAMAGED);
    const verdict = WEBP_HIDDEN.has(name)
      ? 'hidden'
      : WEBP_ANIMATED.has(name)
        ? 'animated'
        : ['VP8 ', 'VP8L', 'VP8X', 'ALPH'].includes(name)
          ? 'keep'
          : 'unexpected';
    parts.push({ name, start: pos, end, verdict });
    pos = end;
  }
  const first = parts[0];
  if (!first) return fail(DAMAGED);
  const images = parts.filter((p) => p.name === 'VP8 ' || p.name === 'VP8L');
  const walk: Walk = { type: 'image/webp', parts, end: total, width: 0, height: 0 };
  if (first.name === 'VP8X') {
    if (le32(b, first.start + 4) !== 10) return fail(DAMAGED);
    const flags = b[first.start + 8]!;
    if (flags & FLAG_RESERVED) return fail(DAMAGED);
    first.verdict = flags & FLAG_ANIM ? 'animated' : flags & (FLAG_ICC | FLAG_EXIF | FLAG_XMP) ? 'hidden' : 'keep';
    walk.width = le24(b, first.start + 12) + 1;
    walk.height = le24(b, first.start + 15) + 1;
    // Allowed after VP8X: [ALPH] VP8, or VP8L (metadata chunks are judged by their own verdicts).
    const body = parts.slice(1).filter((p) => p.verdict === 'keep');
    const shape = body.map((p) => p.name).join(',');
    if (shape !== 'ALPH,VP8 ' && shape !== 'VP8 ' && shape !== 'VP8L') {
      for (const p of body) if (p.name === 'VP8X' || (p.name === 'ALPH' && shape !== 'ALPH,VP8 ')) p.verdict = 'unexpected';
      if (images.length !== 1) for (const p of images.slice(1)) p.verdict = 'unexpected';
      if (images.length === 0 && !parts.some((p) => p.verdict === 'animated')) walk.problem = DAMAGED;
    }
    const image = images[0];
    if (image) {
      const s = bitstreamSize(b, image);
      if (!s) return fail(DAMAGED);
      if (s.width !== walk.width || s.height !== walk.height) walk.problem = "its size doesn't match its picture";
    }
  } else {
    if (first.name !== 'VP8 ' && first.name !== 'VP8L') {
      if (first.verdict === 'keep') first.verdict = 'unexpected';
      return walk.parts.some((p) => p.verdict !== 'keep') ? walk : fail(DAMAGED);
    }
    for (const p of parts.slice(1)) if (p.verdict === 'keep') p.verdict = 'unexpected';
    const s = bitstreamSize(b, first);
    if (!s) return fail(DAMAGED);
    walk.width = s.width;
    walk.height = s.height;
  }
  if (walk.width === 0 || walk.height === 0) return fail(DAMAGED);
  return walk;
}

// ── the two entry points ─────────────────────────────────────────────────────────────────────────

function walk(b: Uint8Array): Walk | Fail {
  const type = sniff(b);
  if (!type) return fail(looksLikeSvg(b) ? SVG : NOT_RASTER);
  return type === 'image/png' ? walkPng(b) : type === 'image/jpeg' ? walkJpeg(b) : walkWebp(b);
}

/** Accepts a single still PNG, JPEG or WebP picture with no hidden details, and gives its size. */
export function inspectRaster(bytes: Uint8Array): RasterCheck {
  const w = walk(bytes);
  if ('ok' in w) return w;
  const bad = (v: Part['verdict']) => w.parts.find((p) => p.verdict === v);
  if (bad('animated')) return fail(ANIMATED);
  if (bad('hidden')) return fail(HIDDEN);
  const odd = bad('unexpected');
  if (odd) return fail(unexpected(odd.name.trim()));
  if (w.problem) return fail(w.problem);
  if (w.end < bytes.length) return fail(TRAILING);
  return { ok: true, type: w.type, width: w.width, height: w.height };
}

/**
 * The same picture without its hidden details (and without anything after its end), or null when
 * it isn't a picture `inspectRaster` could accept once cleaned (another format, damaged, animated,
 * or with unexpected parts).
 */
export function stripMetadata(bytes: Uint8Array): Uint8Array | null {
  const w = walk(bytes);
  if ('ok' in w) return null;
  if (w.parts.some((p) => p.verdict === 'animated')) return null;
  // PNG ancillary chunks (lower-case first letter) the policy doesn't know can go too.
  for (const p of w.parts) if (w.type === 'image/png' && p.verdict === 'unexpected' && /^[a-z]/.test(p.name)) p.verdict = 'hidden';
  if (w.parts.some((p) => p.verdict === 'unexpected') || w.problem) return null;
  const head = w.type === 'image/png' ? bytes.subarray(0, 8) : w.type === 'image/webp' ? bytes.slice(0, 12) : new Uint8Array();
  const kept = w.parts.filter((p) => p.verdict !== 'hidden' || (w.type === 'image/webp' && p.name === 'VP8X'));
  const size = head.length + kept.reduce((n, p) => n + p.end - p.start, 0);
  const out = new Uint8Array(size);
  out.set(head, 0);
  let o = head.length;
  for (const p of kept) {
    out.set(bytes.subarray(p.start, p.end), o);
    if (p.name === 'VP8X') out[o + 8] = out[o + 8]! & ~(FLAG_ICC | FLAG_EXIF | FLAG_XMP);
    o += p.end - p.start;
  }
  if (w.type === 'image/webp') {
    const body = size - 8;
    out.set([body & 255, (body >>> 8) & 255, (body >>> 16) & 255, (body >>> 24) & 255], 4);
  }
  const check = inspectRaster(out);
  return check.ok ? out : null;
}
