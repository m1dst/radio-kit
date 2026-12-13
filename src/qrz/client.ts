/**
 * One read from a QRZ.com logbook (the Logbook API's FETCH). Works in Workers, browsers and Node:
 * the caller passes `fetch`, so tests and stand-ins need no network.
 */
import { QrzError, QrzLimited, QrzUnavailable, QrzUnreadable } from './errors.js';
import { buildFetchOptions, type FetchOptions } from './options.js';
import { decodeReply, QRZ_MAX_REPLY_CHARS, type QrzReply } from './reply.js';

export const QRZ_LOGBOOK_URL = 'https://logbook.qrz.com/api';

export interface QrzFetchInput {
  /** The logbook's API key. Never logged or echoed by this module. */
  key: string;
  options: FetchOptions;
  /** QRZ asks every program to identify itself; see qrzUserAgent. */
  userAgent: string;
  /** Another address, for a local stand-in. Defaults to QRZ's. */
  url?: string;
  timeoutMs?: number;
}

/** `App/version (contact)`, cut to 128 characters with the closing bracket kept. */
export function qrzUserAgent(app: string, version: string, contact: string): string {
  const full = `${app}/${version} (${contact})`;
  return full.length <= 128 ? full : `${full.slice(0, 127)})`;
}

export async function qrzFetch(fetchFn: typeof fetch, input: QrzFetchInput): Promise<QrzReply> {
  const body = new URLSearchParams({ KEY: input.key, ACTION: 'FETCH', OPTION: buildFetchOptions(input.options) });
  let res: Response;
  try {
    res = await fetchFn(input.url ?? QRZ_LOGBOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': input.userAgent },
      body: body.toString(),
      signal: AbortSignal.timeout(input.timeoutMs ?? 15_000),
    });
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    throw new QrzUnavailable(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network');
  }
  if (res.status === 429) throw new QrzLimited();
  if (res.status >= 500) throw new QrzUnavailable('server');
  if (!res.ok) throw new QrzUnreadable(`HTTP ${res.status}`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > QRZ_MAX_REPLY_CHARS) throw new QrzUnreadable('too large');
  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    if (e instanceof QrzError) throw e;
    throw new QrzUnavailable('network');
  }
  return decodeReply(text);
}
