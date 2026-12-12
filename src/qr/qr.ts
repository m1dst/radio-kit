/**
 * QR code encoder for links printed on certificates: byte mode, error correction level M, versions
 * 1 to 10 (up to 213 bytes). Hand-written so the sites take no runtime dependency for it. Follows
 * ISO/IEC 18004: Reed-Solomon over GF(256), the eight masks scored by the four penalty rules,
 * format and version information. Moved from War Machines (spec 016, research R9; ADR-0009 there)
 * for Worked All's certificates too.
 *
 * `qrMatrix(text)` returns rows of modules, `true` for dark, without the quiet zone (draw at least
 * four light modules round it).
 */

/** Per version 1 to 10, level M: EC codewords per block and the data codewords of each block. */
const BLOCKS: { ec: number; data: number[] }[] = [
  { ec: 10, data: [16] },
  { ec: 16, data: [28] },
  { ec: 26, data: [44] },
  { ec: 18, data: [32, 32] },
  { ec: 24, data: [43, 43] },
  { ec: 16, data: [27, 27, 27, 27] },
  { ec: 18, data: [31, 31, 31, 31] },
  { ec: 22, data: [38, 38, 39, 39] },
  { ec: 22, data: [36, 36, 36, 37, 37] },
  { ec: 26, data: [43, 43, 43, 43, 44] },
];
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
/** Remainder bits after the codewords, versions 1 to 10. */
const REMAINDER = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
export const MAX_BYTES = 213;

// GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
}
const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!);

/** Generator polynomial of degree n, highest power first (leading 1 omitted). */
function generator(n: number): number[] {
  let poly = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ mul(poly[j]!, EXP[i]!);
    }
    poly = next;
  }
  return poly.slice(1);
}

/** Reed-Solomon error correction codewords for `data`. */
export function rsEncode(data: readonly number[], n: number): number[] {
  const gen = generator(n);
  const rem = new Array<number>(n).fill(0);
  for (const d of data) {
    const factor = d ^ rem.shift()!;
    rem.push(0);
    for (let i = 0; i < n; i++) rem[i]! ^= mul(gen[i]!, factor);
  }
  return rem;
}

/** The smallest version (1 to 10) that holds `bytes` in byte mode at level M. */
export function versionFor(bytes: number): number {
  for (let v = 1; v <= 10; v++) {
    const capacityBits = BLOCKS[v - 1]!.data.reduce((a, b) => a + b, 0) * 8;
    if (4 + (v < 10 ? 8 : 16) + bytes * 8 <= capacityBits) return v;
  }
  throw new Error(`QR: ${bytes} bytes do not fit version 10 (at most ${MAX_BYTES})`);
}

/** Data and EC codewords, interleaved, for `bytes` at `version`. */
export function codewords(bytes: Uint8Array, version: number): number[] {
  const spec = BLOCKS[version - 1]!;
  const capacity = spec.data.reduce((a, b) => a + b, 0);
  const bits: number[] = [];
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  const blocks: number[][] = [];
  let at = 0;
  for (const n of spec.data) {
    blocks.push(data.slice(at, at + n));
    at += n;
  }
  const ecBlocks = blocks.map((b) => rsEncode(b, spec.ec));
  const out: number[] = [];
  const longest = Math.max(...spec.data);
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.length) out.push(b[i]!);
  for (let i = 0; i < spec.ec; i++) for (const b of ecBlocks) out.push(b[i]!);
  return out;
}

/** The 15 format bits for level M and `mask`, as placed (BCH(15,5), XOR 0x5412). */
export function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask; // level M is 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
}

/** The 18 version bits (BCH(18,6)) for versions 7 and above. */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | (rem & 0xfff);
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

class Grid {
  readonly size: number;
  readonly dark: boolean[][];
  readonly fixed: boolean[][];
  constructor(readonly version: number) {
    this.size = version * 4 + 17;
    this.dark = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.fixed = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
  }
  set(x: number, y: number, dark: boolean) {
    this.dark[y]![x] = dark;
    this.fixed[y]![x] = true;
  }
  functionPatterns() {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      this.set(6, i, i % 2 === 0);
      this.set(i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [
      [3, 3],
      [n - 4, 3],
      [3, n - 4],
    ] as const)
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= n || y >= n) continue;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          this.set(x, y, d !== 2 && d !== 4);
        }
    const pos = ALIGN[this.version - 1]!;
    for (let i = 0; i < pos.length; i++)
      for (let j = 0; j < pos.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.set(pos[i]! + dx, pos[j]! + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    this.format(0); // reserve
    if (this.version >= 7) {
      const bits = versionBits(this.version);
      for (let i = 0; i < 18; i++) {
        const on = ((bits >>> i) & 1) === 1;
        const a = n - 11 + (i % 3);
        const b = Math.floor(i / 3);
        this.set(a, b, on);
        this.set(b, a, on);
      }
    }
  }
  format(mask: number) {
    const bits = formatBits(mask);
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    const n = this.size;
    for (let i = 0; i <= 5; i++) this.set(8, i, bit(i));
    this.set(8, 7, bit(6));
    this.set(8, 8, bit(7));
    this.set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) this.set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) this.set(8, n - 15 + i, bit(i));
    this.set(8, n - 8, true); // dark module
  }
  place(cw: readonly number[]) {
    const n = this.size;
    const total = cw.length * 8 + REMAINDER[this.version - 1]!;
    let i = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let vert = 0; vert < n; vert++)
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const y = upward ? n - 1 - vert : vert;
          if (this.fixed[y]![x] || i >= total) continue;
          this.dark[y]![x] = i < cw.length * 8 ? ((cw[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1 : false;
          i++;
        }
    }
  }
  mask(m: number) {
    const f = MASKS[m]!;
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) if (!this.fixed[y]![x] && f(x, y)) this.dark[y]![x] = !this.dark[y]![x];
  }
}

/** Penalty score of a finished matrix (ISO/IEC 18004 rules N1 to N4). */
export function penalty(m: readonly boolean[][]): number {
  const n = m.length;
  let score = 0;
  const lines: boolean[][] = [];
  for (let y = 0; y < n; y++) lines.push(m[y]!.slice());
  for (let x = 0; x < n; x++) lines.push(m.map((row) => row[x]!));
  const finder = [true, false, true, true, true, false, true];
  for (const line of lines) {
    // N1: runs of five or more.
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    // N3: 1:1:3:1:1 with four light modules on either side.
    for (let i = 0; i + 7 <= n; i++) {
      if (!finder.every((v, k) => line[i + k] === v)) continue;
      const lightBefore = [1, 2, 3, 4].every((k) => i - k < 0 || !line[i - k]);
      const lightAfter = [0, 1, 2, 3].every((k) => i + 7 + k >= n || !line[i + 7 + k]);
      if (lightBefore) score += 40;
      if (lightAfter) score += 40;
    }
  }
  // N2: 2x2 blocks of one colour.
  for (let y = 0; y + 1 < n; y++)
    for (let x = 0; x + 1 < n; x++) {
      const c = m[y]![x];
      if (m[y]![x + 1] === c && m[y + 1]![x] === c && m[y + 1]![x + 1] === c) score += 3;
    }
  // N4: balance of dark and light.
  let dark = 0;
  for (const row of m) for (const v of row) if (v) dark++;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

/** QR modules for `text` (UTF-8, byte mode, level M). `mask` forces a mask (0 to 7), for tests. */
export function qrMatrix(text: string, opts: { mask?: number } = {}): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = versionFor(bytes.length);
  const cw = codewords(bytes, version);
  const build = (mask: number) => {
    const g = new Grid(version);
    g.functionPatterns();
    g.place(cw);
    g.mask(mask);
    g.format(mask);
    return g.dark;
  };
  if (opts.mask !== undefined) return build(opts.mask);
  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = build(mask);
    const s = penalty(m);
    if (s < bestScore) {
      best = m;
      bestScore = s;
    }
  }
  return best!;
}

/** Which modules are fixed patterns (finders, timing, alignment, format, version) at `version`; for tests. */
export function functionMap(version: number): boolean[][] {
  const g = new Grid(version);
  g.functionPatterns();
  return g.fixed;
}

/** EC codewords per block and data codewords of each block at `version` (level M); for tests. */
export function blockSpec(version: number): { ec: number; data: number[] } {
  return BLOCKS[version - 1]!;
}

/** The mask a matrix uses, read back from its format bits (for tests and checks). */
export function maskOf(m: readonly boolean[][]): number {
  let bits = 0;
  for (let i = 14; i >= 9; i--) bits = (bits << 1) | (m[8]![14 - i] ? 1 : 0);
  bits = (bits << 1) | (m[8]![7] ? 1 : 0);
  bits = (bits << 1) | (m[8]![8] ? 1 : 0);
  bits = (bits << 1) | (m[7]![8] ? 1 : 0);
  for (let i = 5; i >= 0; i--) bits = (bits << 1) | (m[i]![8] ? 1 : 0);
  // bits now holds format bits 14..0 in that order; undo the XOR mask and read the mask field.
  return ((bits ^ 0x5412) >>> 10) & 0b111;
}
