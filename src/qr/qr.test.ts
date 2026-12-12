/**
 * QR encoder (moved from War Machines spec 016, research R9). Checked against values published for ISO/IEC 18004 (the
 * Reed-Solomon codewords of the "HELLO WORLD" 1-M example, the format and version bit strings and
 * the byte capacity of each version), and by reading every generated code back with an
 * independent reader below: format bits, unmasking, the zigzag codeword order, de-interleaving,
 * the error correction codewords and the byte-mode payload.
 */
import { describe, expect, it } from 'vitest';
import { MAX_BYTES, blockSpec, formatBits, functionMap, maskOf, penalty, qrMatrix, rsEncode, versionBits, versionFor } from './qr.js';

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

/** Reads a level-M byte-mode code back to its text, checking every block's EC codewords. */
function read(m: boolean[][]): string {
  const n = m.length;
  const version = (n - 17) / 4;
  const fixed = functionMap(version);
  const mask = MASKS[maskOf(m)]!;
  const bits: number[] = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < n; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? n - 1 - vert : vert;
        if (!fixed[y]![x]) bits.push((m[y]![x] ? 1 : 0) ^ (mask(x, y) ? 1 : 0));
      }
  }
  const spec = blockSpec(version);
  const total = spec.data.reduce((a, b) => a + b, 0) + spec.ec * spec.data.length;
  const cw: number[] = [];
  for (let i = 0; i < total; i++) cw.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  // De-interleave.
  const blocks = spec.data.map(() => [] as number[]);
  let at = 0;
  for (let i = 0; i < Math.max(...spec.data); i++) for (let b = 0; b < blocks.length; b++) if (i < spec.data[b]!) blocks[b]!.push(cw[at++]!);
  const ec = spec.data.map(() => [] as number[]);
  for (let i = 0; i < spec.ec; i++) for (let b = 0; b < blocks.length; b++) ec[b]!.push(cw[at++]!);
  blocks.forEach((b, i) => expect(rsEncode(b, spec.ec), `block ${i} EC`).toEqual(ec[i]));
  const data = blocks.flat();
  const dbits = data.flatMap((byte) => Array.from({ length: 8 }, (_, k) => (byte >>> (7 - k)) & 1));
  const take = (len: number) => dbits.splice(0, len).reduce((a, b) => (a << 1) | b, 0);
  expect(take(4), 'byte mode').toBe(0b0100);
  const len = take(version < 10 ? 8 : 16);
  return new TextDecoder().decode(new Uint8Array(Array.from({ length: len }, () => take(8))));
}

describe('QR encoder: published values', () => {
  it('Reed-Solomon: the EC codewords of the 1-M "HELLO WORLD" example', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(rsEncode(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it('format information for level M, masks 0 to 7', () => {
    const table = [
      '101010000010010',
      '101000100100101',
      '101111001111100',
      '101101101001011',
      '100010111111001',
      '100000011001110',
      '100111110010111',
      '100101010100000',
    ];
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((m) => formatBits(m).toString(2).padStart(15, '0'))).toEqual(table);
  });

  it('version information for version 7', () => {
    expect(versionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100');
  });

  it('chooses the smallest version by the level-M byte capacity of each version', () => {
    const capacity = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
    capacity.forEach((c, i) => {
      expect(versionFor(c), `${c} bytes`).toBe(i + 1);
      if (i < 9) expect(versionFor(c + 1), `${c + 1} bytes`).toBe(i + 2);
    });
    expect(MAX_BYTES).toBe(213);
    expect(() => versionFor(214)).toThrow();
  });
});

describe('QR encoder: structure', () => {
  it('has the size, finder patterns, timing patterns and dark module of its version', () => {
    const m = qrMatrix('https://wm.example/certificates/2026-12/G4ABC');
    const n = m.length;
    expect((n - 17) % 4).toBe(0);
    const finder = (ox: number, oy: number) => {
      for (let y = 0; y < 7; y++)
        for (let x = 0; x < 7; x++) {
          const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
          expect(m[oy + y]![ox + x], `finder at ${ox},${oy}`).toBe(d !== 2);
        }
    };
    finder(0, 0);
    finder(n - 7, 0);
    finder(0, n - 7);
    for (let i = 8; i < n - 8; i++) {
      expect(m[6]![i]).toBe(i % 2 === 0);
      expect(m[i]![6]).toBe(i % 2 === 0);
    }
    expect(m[n - 8]![8]).toBe(true);
  });
});

describe('QR encoder: read back', () => {
  const texts = [
    'A',
    'https://wm.example/c/2026-12/G4ABC',
    'https://wm.example.org/certificates/2026-12b/DL%2FG4ABC%2FP',
    `https://warmachines.example-radio-club.org.uk/certificates/2026-12b/${'X'.repeat(60)}`,
    'é'.repeat(20),
  ];

  for (const text of texts)
    it(`reads back "${text.slice(0, 40)}" with the chosen mask`, () => {
      expect(read(qrMatrix(text))).toBe(text);
    });

  it('reads back with every mask, at every version 1 to 10', () => {
    for (const bytes of [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]) {
      const text = 'h'.repeat(bytes);
      for (let mask = 0; mask < 8; mask++) {
        const m = qrMatrix(text, { mask });
        expect(maskOf(m)).toBe(mask);
        expect(read(m)).toBe(text);
      }
    }
  });

  it('picks the mask with the lowest penalty', () => {
    const text = 'https://wm.example/certificates/2026-11/M0ABC';
    const chosen = qrMatrix(text);
    const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => penalty(qrMatrix(text, { mask })));
    expect(penalty(chosen)).toBe(Math.min(...scores));
  });
});
