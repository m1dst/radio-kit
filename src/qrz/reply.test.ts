/**
 * Replies are hand-made from the shape published clients describe (Worked All 032 research R1):
 * `RESULT=OK&COUNT=n&ADIF=…` as name=value pairs. Swap in scrubbed real replies once checked.
 */
import { describe, expect, it } from 'vitest';
import { QrzLimited, QrzRefused, QrzUnreadable } from './errors.js';
import { decodeReply, qrzRecords } from './reply.js';

const rec = (logid: number | null, call = 'AT3TST') =>
  `<call:${call.length}>${call}<qso_date:8>20260101<time_on:4>1200<band:3>20m<mode:2>CW<station_callsign:5>M0TST` +
  (logid === null ? '' : `<app_qrzlog_logid:${String(logid).length}>${logid}`) +
  '<eor>';
const KEY = 'ABCD-1234-EFGH-5678';

describe('decodeReply', () => {
  it('reads records sent as raw ADIF', () => {
    const adif = rec(11) + rec(12);
    const r = decodeReply(`RESULT=OK&COUNT=2&ADIF=${adif}`);
    expect(r).toEqual({ kind: 'records', count: 2, adif });
  });

  it('reads records whose ADIF is entity-encoded', () => {
    const adif = rec(11);
    const encoded = adif.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    expect(decodeReply(`RESULT=OK&COUNT=1&ADIF=${encoded}`)).toEqual({ kind: 'records', count: 1, adif });
  });

  it('reads records whose ADIF is URL-encoded', () => {
    const adif = rec(11);
    expect(decodeReply(`RESULT=OK&COUNT=1&ADIF=${encodeURIComponent(adif)}`)).toEqual({ kind: 'records', count: 1, adif });
  });

  it('keeps an ampersand inside a record', () => {
    const adif = '<call:6>AT3TST<comment:5>R & R<app_qrzlog_logid:1>7<eor>';
    expect(decodeReply(`RESULT=OK&COUNT=1&ADIF=${adif}`)).toEqual({ kind: 'records', count: 1, adif });
  });

  it('reads a list of log ids', () => {
    expect(decodeReply('RESULT=OK&COUNT=3&LOGIDS=11,12,40')).toEqual({ kind: 'logids', ids: [11, 12, 40] });
  });

  it.each([
    ['COUNT=0', 'RESULT=OK&COUNT=0'],
    ['OK without ADIF', 'RESULT=OK'],
    ['a FAIL saying there were no records', 'RESULT=FAIL&REASON=no log entries found&COUNT=0'],
  ])('reads %s as empty', (_, text) => {
    expect(decodeReply(text)).toEqual({ kind: 'empty' });
  });

  it.each([
    ['RESULT=AUTH', 'RESULT=AUTH&REASON=invalid api key ' + KEY],
    ['a bad key', 'RESULT=FAIL&REASON=invalid api key'],
    ['no subscription', 'RESULT=FAIL&REASON=user does not have a valid QRZ subscription'],
  ])('refuses on %s', (_, text) => {
    expect(() => decodeReply(text)).toThrow(QrzRefused);
  });

  it('reports a limit', () => {
    expect(() => decodeReply('RESULT=FAIL&REASON=rate limit exceeded, slow down')).toThrow(QrzLimited);
  });

  it.each([
    ['an HTML page', '<!DOCTYPE html><html><body>Bad gateway</body></html>'],
    ['no RESULT', 'COUNT=1&ADIF=x'],
    ['an unknown FAIL', 'RESULT=FAIL&REASON=something new'],
    ['bad log ids', 'RESULT=OK&LOGIDS=11,x'],
    ['a reply over 4 MiB', 'RESULT=OK&COUNT=1&ADIF=' + 'x'.repeat(4 * 1024 * 1024)],
  ])('calls %s unreadable', (_, text) => {
    expect(() => decodeReply(text)).toThrow(QrzUnreadable);
  });

  it('never puts the reply or a key in an error message', () => {
    for (const text of ['RESULT=AUTH&REASON=invalid api key ' + KEY, `<html>${KEY}</html>`, `RESULT=FAIL&REASON=${KEY}`]) {
      try {
        decodeReply(text);
        expect.unreachable();
      } catch (e) {
        expect((e as Error).message).not.toContain(KEY);
        expect((e as Error).message).not.toContain('html');
      }
    }
  });
});

describe('qrzRecords', () => {
  it('pairs each record with its QRZ log id', () => {
    const out = qrzRecords(rec(11) + rec(12, 'G4TST'));
    expect(out.map((r) => [r.logid, r.record.CALL])).toEqual([
      [11, 'AT3TST'],
      [12, 'G4TST'],
    ]);
  });

  it('calls a record without a log id unreadable', () => {
    expect(() => qrzRecords(rec(11) + rec(null))).toThrow(QrzUnreadable);
  });
});
