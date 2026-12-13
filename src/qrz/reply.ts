/**
 * Reading a QRZ Logbook API reply: `name=value` pairs joined by `&`, e.g.
 * `RESULT=OK&COUNT=2&ADIF=<call:6>…`. The ADIF value may itself hold `&`, so the reply is split only
 * where a known name follows. ADIF may come raw, entity-encoded or URL-encoded; all three are read.
 */
import { parseAdif, type AdifRecord } from '../adif/parse.js';
import { QrzLimited, QrzRefused, QrzUnreadable } from './errors.js';

export type QrzReply = { kind: 'records'; count: number; adif: string } | { kind: 'logids'; ids: number[] } | { kind: 'empty' };

/** Replies above this are refused unread: a page of 250 records is far smaller. */
export const QRZ_MAX_REPLY_CHARS = 4 * 1024 * 1024;

const NAMES = ['RESULT', 'REASON', 'COUNT', 'LOGIDS', 'ADIF', 'EXTENDED', 'LOGID', 'STATUS', 'DATA'];
const SPLIT = new RegExp(`&(?=(?:${NAMES.join('|')})=)`);

const EMPTY_REASON = /\bno (?:log ?)?(?:entries|records|qsos?)\b|\bnothing\b/i;
const REFUSED_REASON = /invalid (?:api )?key|api key|access key|not authori[sz]ed|unauthori[sz]ed|subscription|permission|denied/i;
const LIMIT_REASON = /rate|limit|too many|slow down|throttl/i;

function decodeValue(v: string): string {
  let out = v;
  if (/%3[cC]|%3[eE]/.test(out)) {
    try {
      out = decodeURIComponent(out.replace(/\+/g, ' '));
    } catch {
      throw new QrzUnreadable('bad encoding');
    }
  }
  if (out.includes('&lt;'))
    out = out
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  return out;
}

/** Reads one reply. Throws QrzRefused, QrzLimited or QrzUnreadable; never echoes the reply. */
export function decodeReply(text: string): QrzReply {
  if (text.length > QRZ_MAX_REPLY_CHARS) throw new QrzUnreadable('too large');
  const head = text.slice(0, 200).trimStart().toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html')) throw new QrzUnreadable('a web page');
  const fields = new Map<string, string>();
  for (const part of text.split(SPLIT)) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim().toUpperCase();
    if (!fields.has(name)) fields.set(name, part.slice(eq + 1));
  }
  const result = fields.get('RESULT')?.trim().toUpperCase();
  if (!result) throw new QrzUnreadable('no result');
  const reason = fields.get('REASON') ?? '';
  if (result === 'AUTH') throw new QrzRefused();
  if (result === 'FAIL') {
    if (EMPTY_REASON.test(reason)) return { kind: 'empty' };
    if (REFUSED_REASON.test(reason)) throw new QrzRefused();
    if (LIMIT_REASON.test(reason)) throw new QrzLimited();
    throw new QrzUnreadable('failed');
  }
  if (result !== 'OK') throw new QrzUnreadable('unknown result');
  const count = Number(fields.get('COUNT') ?? NaN);
  const logids = fields.get('LOGIDS');
  if (logids !== undefined) {
    const raw = decodeValue(logids).trim();
    if (!raw) return { kind: 'empty' };
    const ids = raw.split(',').map((s) => s.trim());
    if (!ids.every((s) => /^\d+$/.test(s))) throw new QrzUnreadable('bad log ids');
    return { kind: 'logids', ids: ids.map(Number) };
  }
  const adif = fields.get('ADIF');
  if (adif === undefined || count === 0) return { kind: 'empty' };
  const decoded = decodeValue(adif);
  if (!decoded.trim()) return { kind: 'empty' };
  return { kind: 'records', count: Number.isInteger(count) ? count : 0, adif: decoded };
}

/** Each record of a reply with its QRZ log id (`app_qrzlog_logid`); a record without one is unreadable. */
export function qrzRecords(adif: string): { logid: number; record: AdifRecord }[] {
  const parsed = parseAdif(adif.includes('<eoh>') || adif.includes('<EOH>') ? adif : `<eoh>${adif}`);
  return parsed.records.map((record) => {
    const raw = record.APP_QRZLOG_LOGID;
    if (!raw || !/^\d+$/.test(raw.trim())) throw new QrzUnreadable('a record without a log id');
    return { logid: Number(raw.trim()), record };
  });
}
