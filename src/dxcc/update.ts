/**
 * Country-file updates (contracts/dxcc.md; 001 T043). The kit performs no I/O by itself: `fetch`
 * is injected. Nothing personal is sent: the User-Agent defaults to "radio-kit-cty-updater".
 *
 * The pieces are exported separately so a product can run them as separate bounded steps (Worked
 * All runs fetch, parse and diff in different Worker invocations to stay within 10 ms of CPU):
 * `fetchCountryFile` (conditional GET and version-marker peek), `parseCountryFile`,
 * `checkSanity`/`isNewer`, `diffCountryFiles`. `checkForUpdate` runs them all in one go.
 */
import { compileCountryTable } from './compile.js';
import { diffCountryFiles, type CountryFileDiff } from './diff.js';
import { parseCountryFile } from './parse.js';
import { CountryFileError, type CompiledCountryTable, type CountryFile, type CountryTable } from './types.js';

export const DEFAULT_COUNTRY_FILE_URL = 'https://www.country-files.com/cty/cty.dat';
const DEFAULT_USER_AGENT = 'radio-kit-cty-updater';
const DEFAULT_MAX_BYTES = 2_000_000;
/** Sanity thresholds against the current version (data-model UpdateResult). */
export const MIN_ENTITY_RATIO = 0.95;
export const MIN_ALIAS_RATIO = 0.9;

export interface FetchOptions {
  fetch: typeof fetch;
  url?: string;
  ifModifiedSince?: string;
  ifNoneMatch?: string;
  userAgent?: string;
  /** Bodies larger than this are refused (default 2 MB, the D1 row limit). */
  maxBytes?: number;
}

export type FetchRejectReason = 'unreachable' | 'http-error' | 'too-large';
export type UpdateRejectReason = FetchRejectReason | 'parse-error' | 'not-newer' | 'sanity-failed';

export type FetchResult =
  | { status: 'fetched'; text: string; marker: string | null; etag: string | null; lastModified: string | null }
  | { status: 'not-modified' }
  | { status: 'rejected'; reason: FetchRejectReason; detail: string };

export interface SanityFailure {
  reason: 'sanity-failed';
  sanityDetail: 'entities' | 'aliases';
  detail: string;
}

export type UpdateResult =
  | { status: 'updated'; file: CountryFile; compiled: CompiledCountryTable; diff: CountryFileDiff; etag: string | null; lastModified: string | null }
  | { status: 'not-modified' }
  | { status: 'rejected'; reason: UpdateRejectReason; detail: string; sanityDetail?: 'entities' | 'aliases'; seenVersion?: string };

/** The `VERyyyymmdd` marker, found by string search without parsing (cheap). */
export function peekVersionMarker(text: string): string | null {
  const m = /=(VER\d{8})\b/.exec(text);
  return m ? m[1]! : null;
}

export async function fetchCountryFile(opts: FetchOptions): Promise<FetchResult> {
  const headers: Record<string, string> = { 'User-Agent': opts.userAgent ?? DEFAULT_USER_AGENT };
  if (opts.ifModifiedSince) headers['If-Modified-Since'] = opts.ifModifiedSince;
  if (opts.ifNoneMatch) headers['If-None-Match'] = opts.ifNoneMatch;
  let res: Response;
  try {
    res = await opts.fetch(opts.url ?? DEFAULT_COUNTRY_FILE_URL, { headers });
  } catch (e) {
    return { status: 'rejected', reason: 'unreachable', detail: e instanceof Error ? e.name : 'fetch failed' };
  }
  if (res.status === 304) return { status: 'not-modified' };
  if (!res.ok) return { status: 'rejected', reason: 'http-error', detail: `HTTP ${res.status}` };
  const max = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const declared = Number(res.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > max) return { status: 'rejected', reason: 'too-large', detail: `${declared} bytes > ${max}` };
  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    return { status: 'rejected', reason: 'unreachable', detail: e instanceof Error ? e.name : 'body read failed' };
  }
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > max) return { status: 'rejected', reason: 'too-large', detail: `${bytes} bytes > ${max}` };
  return { status: 'fetched', text, marker: peekVersionMarker(text), etag: res.headers.get('ETag'), lastModified: res.headers.get('Last-Modified') };
}

/** Null when `next` is a plausible successor of `current` (or there is no current version). */
export function checkSanity(current: CountryTable | null, next: CountryTable): SanityFailure | null {
  if (!current) return null;
  if (next.entities.length < MIN_ENTITY_RATIO * current.entities.length) {
    return { reason: 'sanity-failed', sanityDetail: 'entities', detail: `${next.entities.length} entities < 95% of ${current.entities.length}` };
  }
  if (next.aliases.size < MIN_ALIAS_RATIO * current.aliases.size) {
    return { reason: 'sanity-failed', sanityDetail: 'aliases', detail: `${next.aliases.size} prefixes < 90% of ${current.aliases.size}` };
  }
  return null;
}

/** True when `next` has a version strictly later than `current`'s (or there is no current). */
export function isNewer(current: CountryTable | null, next: CountryTable): boolean {
  if (!next.version) return false;
  if (!current?.version) return true;
  return next.version.date > current.version.date;
}

export async function checkForUpdate(opts: FetchOptions & { current: CountryTable | null }): Promise<UpdateResult> {
  const fetched = await fetchCountryFile(opts);
  if (fetched.status !== 'fetched') return fetched;
  let file: CountryFile;
  try {
    file = parseCountryFile(fetched.text, { source: opts.url ?? DEFAULT_COUNTRY_FILE_URL });
  } catch (e) {
    return { status: 'rejected', reason: 'parse-error', detail: e instanceof CountryFileError ? e.message : 'unparsable' };
  }
  if (!file.version) return { status: 'rejected', reason: 'parse-error', detail: 'no version marker' };
  const seenVersion = file.version.date;
  if (!isNewer(opts.current, file))
    return { status: 'rejected', reason: 'not-newer', detail: `${seenVersion} is not newer than ${opts.current?.version?.date}`, seenVersion };
  const insane = checkSanity(opts.current, file);
  if (insane) return { status: 'rejected', ...insane, seenVersion };
  return {
    status: 'updated',
    file,
    compiled: compileCountryTable(file),
    diff: diffCountryFiles(opts.current ?? { version: null, entities: [], aliases: new Map(), exactCalls: new Map() }, file),
    etag: fetched.etag,
    lastModified: fetched.lastModified,
  };
}
