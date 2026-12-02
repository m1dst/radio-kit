/** 001 T036 (pulled forward by Worked All 003 T008): `fetchCountryFile`, `checkSanity`, `checkForUpdate`. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fakeFetch } from '../testing/index.js';
import { checkForUpdate, checkSanity, DEFAULT_COUNTRY_FILE_URL, fetchCountryFile, parseCountryFile } from './index.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/cty/${name}`, import.meta.url), 'utf8');
const olderText = fixture('basic.dat');
const newerText = fixture('basic-newer.dat');
const current = parseCountryFile(olderText, { source: 'basic.dat' });

/** A file with only the first `n` entities of `text` (and its version marker moved to the end). */
function firstEntities(text: string, n: number, version = 'VER20270301'): string {
  const blocks = text
    .replace(/^#.*\n/gm, '')
    .split(/(?<=;)\n/)
    .filter((b) => b.trim() !== '');
  const kept = blocks.slice(0, n).map((b) => b.replace(/,?=VER\d{8}/, ''));
  return `${kept.join('\n')}\nMarker Land: 1: 1: EU: 0: 0: 0: XX0:\n    XX0,=${version};\n`;
}

describe('fetchCountryFile', () => {
  it('uses the default URL, a non-personal User-Agent, and the conditional headers given', async () => {
    const f = fakeFetch([{ status: 200, body: newerText, headers: { ETag: '"abc"', 'Last-Modified': 'Fri, 15 Jan 2027 10:00:00 GMT' } }]);
    const r = await fetchCountryFile({ fetch: f, ifModifiedSince: 'Mon, 30 Nov 2026 10:00:00 GMT', ifNoneMatch: '"old"' });
    expect(f.calls[0]!.url).toBe(DEFAULT_COUNTRY_FILE_URL);
    expect(DEFAULT_COUNTRY_FILE_URL).toBe('https://www.country-files.com/cty/cty.dat');
    expect(f.calls[0]!.headers.get('User-Agent')).toBe('radio-kit-cty-updater');
    expect(f.calls[0]!.headers.get('If-Modified-Since')).toBe('Mon, 30 Nov 2026 10:00:00 GMT');
    expect(f.calls[0]!.headers.get('If-None-Match')).toBe('"old"');
    expect(r).toEqual({ status: 'fetched', text: newerText, marker: 'VER20270115', etag: '"abc"', lastModified: 'Fri, 15 Jan 2027 10:00:00 GMT' });
  });

  it('omits conditional headers when none are given', async () => {
    const f = fakeFetch([{ status: 200, body: newerText }]);
    await fetchCountryFile({ fetch: f, url: 'https://example.test/cty.dat', userAgent: 'club-site' });
    expect(f.calls[0]!.url).toBe('https://example.test/cty.dat');
    expect(f.calls[0]!.headers.get('If-Modified-Since')).toBeNull();
    expect(f.calls[0]!.headers.get('If-None-Match')).toBeNull();
    expect(f.calls[0]!.headers.get('User-Agent')).toBe('club-site');
  });

  it('reports not-modified on 304', async () => {
    expect(await fetchCountryFile({ fetch: fakeFetch([{ status: 304 }]) })).toEqual({ status: 'not-modified' });
  });

  it('rejects without throwing: unreachable, HTTP error, too large', async () => {
    expect(await fetchCountryFile({ fetch: fakeFetch([new TypeError('network down')]) })).toMatchObject({ status: 'rejected', reason: 'unreachable' });
    expect(await fetchCountryFile({ fetch: fakeFetch([{ status: 500, body: 'oops' }]) })).toMatchObject({
      status: 'rejected',
      reason: 'http-error',
      detail: 'HTTP 500',
    });
    expect(await fetchCountryFile({ fetch: fakeFetch([{ status: 200, body: newerText }]), maxBytes: 100 })).toMatchObject({
      status: 'rejected',
      reason: 'too-large',
    });
  });
});

describe('checkSanity', () => {
  it('passes a complete newer file, and anything when there is no current file', () => {
    expect(checkSanity(current, parseCountryFile(newerText, { source: 'n' }))).toBeNull();
    expect(checkSanity(null, parseCountryFile(firstEntities(olderText, 2), { source: 'x' }))).toBeNull();
  });

  it('fails when entities fall below 95% of current', () => {
    const collapsed = parseCountryFile(firstEntities(olderText, 10), { source: 'c' });
    expect(checkSanity(current, collapsed)).toMatchObject({ reason: 'sanity-failed', sanityDetail: 'entities' });
  });

  it('fails on aliases below 90% when entities are fine', () => {
    // Same entities, but Germany loses most of its 24 prefixes.
    const thin = parseCountryFile(newerText.replace(/DA,DB,DC,DD,DE,DF,DG,DH,DI,DJ,DK,DL,DM,DN,DO,DP,DQ,DR,\n\s*Y2,Y3,Y4,Y5,Y6,Y7,Y8,Y9;/, 'DL;'), {
      source: 't',
    });
    expect(checkSanity(current, thin)).toMatchObject({ reason: 'sanity-failed', sanityDetail: 'aliases' });
  });
});

describe('checkForUpdate', () => {
  it('returns updated with the parsed file, compiled table and diff when newer', async () => {
    const r = await checkForUpdate({ current, fetch: fakeFetch([{ status: 200, body: newerText, headers: { ETag: '"v2"' } }]) });
    expect(r.status).toBe('updated');
    if (r.status !== 'updated') return;
    expect(r.file.version).toEqual({ id: 'VER20270115', date: '2027-01-15' });
    expect(r.compiled.format).toBe('radio-kit/cty-compiled@1');
    expect(r.diff.prefixesAdded).toEqual(['R9X', 'Z6']);
    expect(r.etag).toBe('"v2"');
  });

  it('accepts any valid file when there is no current version', async () => {
    const r = await checkForUpdate({ current: null, fetch: fakeFetch([{ status: 200, body: olderText }]) });
    expect(r.status).toBe('updated');
    if (r.status === 'updated') expect(r.diff.from).toBeNull();
  });

  it('passes through not-modified and fetch rejections', async () => {
    expect(await checkForUpdate({ current, fetch: fakeFetch([{ status: 304 }]) })).toEqual({ status: 'not-modified' });
    expect(await checkForUpdate({ current, fetch: fakeFetch([new Error('dns')]) })).toMatchObject({ status: 'rejected', reason: 'unreachable' });
  });

  it('rejects a parse error, naming the line but never echoing the file', async () => {
    const r = await checkForUpdate({ current, fetch: fakeFetch([{ status: 200, body: fixture('malformed/bad-continent.dat') }]) });
    expect(r).toMatchObject({ status: 'rejected', reason: 'parse-error' });
    if (r.status === 'rejected') expect(r.detail).toMatch(/^line \d+/);
  });

  it('rejects a file without a version marker as a parse error', async () => {
    const r = await checkForUpdate({ current, fetch: fakeFetch([{ status: 200, body: olderText.replace(',=VER20261130', '') }]) });
    expect(r).toMatchObject({ status: 'rejected', reason: 'parse-error', detail: 'no version marker' });
  });

  it('rejects the same or an older version as not-newer, reporting the version seen', async () => {
    expect(await checkForUpdate({ current, fetch: fakeFetch([{ status: 200, body: olderText }]) })).toMatchObject({
      status: 'rejected',
      reason: 'not-newer',
      seenVersion: '2026-11-30',
    });
    const newerCurrent = parseCountryFile(newerText, { source: 'n' });
    expect(await checkForUpdate({ current: newerCurrent, fetch: fakeFetch([{ status: 200, body: olderText }]) })).toMatchObject({
      status: 'rejected',
      reason: 'not-newer',
    });
  });

  it('rejects a collapsed file as sanity-failed with the failing measure', async () => {
    const r = await checkForUpdate({ current, fetch: fakeFetch([{ status: 200, body: firstEntities(olderText, 10) }]) });
    expect(r).toMatchObject({ status: 'rejected', reason: 'sanity-failed', sanityDetail: 'entities', seenVersion: '2027-03-01' });
  });

  it('never mutates current', async () => {
    const before = JSON.stringify({ e: current.entities, a: [...current.aliases], x: [...current.exactCalls], v: current.version });
    await checkForUpdate({ current, fetch: fakeFetch([{ status: 200, body: newerText }]) });
    expect(JSON.stringify({ e: current.entities, a: [...current.aliases], x: [...current.exactCalls], v: current.version })).toBe(before);
  });
});
