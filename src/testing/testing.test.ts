import { describe, expect, it } from 'vitest';
import { parseAdif } from '../adif/index.js';
import { adif, fakeFetch } from './index.js';

describe('testing helpers', () => {
  it('adif() builds parseable ADIF', () => {
    const r = parseAdif(
      adif([
        { CALL: 'DL1ABC', QSO_DATE: '20270301', TIME_ON: '1200', MODE: 'CW', BAND: '20m' },
        { CALL: 'Ü1X', MODE: 'SSB' },
      ]),
    );
    expect(r.errors).toEqual([]);
    expect(r.records.map((x) => x.CALL)).toEqual(['DL1ABC', 'Ü1X']);
  });
  it('fakeFetch() replays responses and records calls', async () => {
    const f = fakeFetch([{ status: 304 }, new Error('offline')]);
    expect((await f('https://example.invalid/a')).status).toBe(304);
    await expect(f('https://example.invalid/b')).rejects.toThrow('offline');
    expect(f.calls.map((c) => c.url)).toEqual(['https://example.invalid/a', 'https://example.invalid/b']);
  });
});
