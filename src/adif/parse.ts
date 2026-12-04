/**
 * ADIF (.adi) parser. Pure TypeScript, no dependencies; runs in browsers, Web Workers and Node.
 *
 * - Fields are length-delimited: `<NAME:LEN[:TYPE]>DATA`. Records end with `<EOR>`, the
 *   optional header with `<EOH>`; tags are case-insensitive and text between fields is ignored.
 * - Lengths are interpreted as UTF-8 **bytes** (ADIF 3.1); if that does not line up with the
 *   next tag but a character-count reading does, the character reading is used (some loggers
 *   count characters).
 * - Malformed tags are skipped, truncated or unterminated records are reported and dropped;
 *   parsing never throws for bad content (only for oversized input).
 */
import { QSO_FIELD_MAX, type QsoInput } from '../ham/qso.js';

export type AdifRecord = Record<string, string>;

export interface AdifError {
  code: 'MALFORMED_TAG' | 'INVALID_LENGTH' | 'TRUNCATED_FIELD' | 'MISSING_EOR' | 'UNTERMINATED_TAG';
  message: string;
  /** Byte offset where the problem was detected. */
  offset: number;
  /** 0-based index of the record being parsed. */
  record: number;
}

export interface AdifParseResult {
  headerText: string;
  header: AdifRecord;
  records: AdifRecord[];
  errors: AdifError[];
  bytes: number;
}

export interface AdifParseOptions {
  /** Default 50 MiB. */
  maxBytes?: number;
  onProgress?: (p: { records: number; bytesRead: number; totalBytes: number }) => void;
  progressEvery?: number;
}

export const DEFAULT_MAX_ADIF_BYTES = 50 * 1024 * 1024;
const LT = 0x3c; // <
const GT = 0x3e; // >
const MAX_ERRORS = 200;

// ignoreBOM stated explicitly (its default) so the file also typechecks against @cloudflare/workers-types.
const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: false });

function isWhitespace(b: number): boolean {
  return b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d;
}

/** Index of the next significant byte after `pos` (skipping whitespace), or bytes.length. */
function nextSignificant(bytes: Uint8Array, pos: number): number {
  let i = pos;
  while (i < bytes.length && isWhitespace(bytes[i]!)) i++;
  return i;
}

/** Byte offset after advancing `chars` UTF-8 code points from `pos` (or -1 if beyond end). */
function advanceChars(bytes: Uint8Array, pos: number, chars: number): number {
  let i = pos;
  for (let c = 0; c < chars; c++) {
    if (i >= bytes.length) return -1;
    const b = bytes[i]!;
    i += b < 0x80 ? 1 : b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
  }
  return i <= bytes.length ? i : -1;
}

export function parseAdif(input: Uint8Array | string, options: AdifParseOptions = {}): AdifParseResult {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_ADIF_BYTES;
  if (bytes.length > maxBytes) throw new Error(`ADIF file too large (${bytes.length} bytes; limit ${maxBytes})`);
  const progressEvery = options.progressEvery ?? 5000;

  const result: AdifParseResult = { headerText: '', header: {}, records: [], errors: [], bytes: bytes.length };
  const addError = (e: AdifError) => {
    if (result.errors.length < MAX_ERRORS) result.errors.push(e);
  };

  let pos = 0;
  let inHeader = false;
  // ADIF: a header exists iff the first character is not '<'.
  const first = nextSignificant(bytes, 0);
  if (first < bytes.length && bytes[first] !== LT) inHeader = true;
  let current: AdifRecord = {};
  let currentHasFields = false;

  while (pos < bytes.length) {
    const lt = bytes.indexOf(LT, pos);
    if (lt < 0) break;
    const gt = bytes.indexOf(GT, lt + 1);
    if (gt < 0) {
      addError({ code: 'UNTERMINATED_TAG', message: 'Tag without closing ">" at end of file', offset: lt, record: result.records.length });
      break;
    }
    const tag = decoder.decode(bytes.subarray(lt + 1, gt)).trim();
    const nextLt = bytes.indexOf(LT, lt + 1);
    if (nextLt >= 0 && nextLt < gt) {
      // A '<' appears before the '>' — the tag at `lt` is broken; resume at the next '<'.
      addError({ code: 'MALFORMED_TAG', message: `Malformed tag near byte ${lt}`, offset: lt, record: result.records.length });
      pos = nextLt;
      continue;
    }
    const upper = tag.toUpperCase();
    if (upper === 'EOH') {
      if (inHeader) {
        const firstTag = bytes.indexOf(LT);
        result.headerText = decoder.decode(bytes.subarray(0, firstTag >= 0 ? firstTag : lt)).trim();
      }
      // Fields parsed so far belonged to the header.
      result.header = current;
      current = {};
      currentHasFields = false;
      inHeader = false;
      pos = gt + 1;
      continue;
    }
    if (upper === 'EOR') {
      if (currentHasFields) {
        result.records.push(current);
        if (options.onProgress && result.records.length % progressEvery === 0)
          options.onProgress({ records: result.records.length, bytesRead: gt + 1, totalBytes: bytes.length });
      }
      current = {};
      currentHasFields = false;
      pos = gt + 1;
      continue;
    }
    const parts = tag.split(':');
    const name = (parts[0] ?? '').trim().toUpperCase();
    const lenStr = (parts[1] ?? '').trim();
    if (!/^[A-Z0-9_]+$/.test(name) || parts.length < 2 || parts.length > 3) {
      addError({ code: 'MALFORMED_TAG', message: `Malformed tag <${tag.slice(0, 40)}>`, offset: lt, record: result.records.length });
      pos = gt + 1;
      continue;
    }
    if (!/^\d{1,8}$/.test(lenStr)) {
      addError({ code: 'INVALID_LENGTH', message: `Invalid length in <${tag.slice(0, 40)}>`, offset: lt, record: result.records.length });
      pos = gt + 1;
      continue;
    }
    const len = Number(lenStr);
    const dataStart = gt + 1;
    let dataEnd = dataStart + len;
    if (dataEnd > bytes.length) {
      addError({ code: 'TRUNCATED_FIELD', message: `Field ${name} declares ${len} bytes but the file ends first`, offset: lt, record: result.records.length });
      current = {};
      currentHasFields = false;
      break;
    }
    // Non-ASCII data: prefer the byte reading unless only the character reading aligns with a tag.
    let hasMultiByte = false;
    for (let i = dataStart; i < dataEnd; i++)
      if (bytes[i]! >= 0x80) {
        hasMultiByte = true;
        break;
      }
    if (!hasMultiByte) {
      // A character-length writer may still have produced multi-byte data longer than `len` bytes.
      const alt = advanceChars(bytes, dataStart, len);
      if (alt > dataEnd) {
        const byteOk = alignsWithTag(bytes, dataEnd);
        if (!byteOk && alignsWithTag(bytes, alt)) dataEnd = alt;
      }
    } else {
      const byteOk = alignsWithTag(bytes, dataEnd);
      if (!byteOk) {
        const alt = advanceChars(bytes, dataStart, len);
        if (alt > 0 && alignsWithTag(bytes, alt)) dataEnd = alt;
      }
    }
    const value = decoder.decode(bytes.subarray(dataStart, dataEnd));
    current[name] = value;
    currentHasFields = true;
    pos = dataEnd;
  }

  if (currentHasFields) {
    if (inHeader) {
      result.header = current;
    } else {
      addError({ code: 'MISSING_EOR', message: 'Last record has no <EOR> and was ignored', offset: bytes.length, record: result.records.length });
    }
  }
  if (inHeader && result.headerText === '') {
    result.headerText = decoder.decode(bytes.subarray(0, Math.min(bytes.length, 200))).trim();
  }
  return result;
}

/** True when the next significant byte after `pos` starts a tag or the file ends. */
function alignsWithTag(bytes: Uint8Array, pos: number): boolean {
  if (pos > bytes.length) return false;
  const i = nextSignificant(bytes, pos);
  return i >= bytes.length || bytes[i] === LT;
}

function field(r: AdifRecord, name: string): string | undefined {
  const v = r[name];
  if (v === undefined) return undefined;
  const t = v.trim();
  return t.length ? t.slice(0, QSO_FIELD_MAX) : undefined;
}

/**
 * Maps an ADIF record to the compact wire format. Only the contacted station's GRIDSQUARE is
 * used as the worked locator. MY_GRIDSQUARE is read only when `extended` is requested, as `myGrid`.
 */
export interface RecordToQsoOptions {
  /**
   * Include the extended optional fields (radio-kit FR-010), including MY_GRIDSQUARE as `myGrid`.
   * Off by default so that War Machines keeps sending exactly what it always has (it never sends
   * the operator's own locator).
   */
  extended?: boolean;
}

export function recordToQsoInput(r: AdifRecord, options: RecordToQsoOptions = {}): QsoInput {
  return {
    call: field(r, 'CALL') ?? '',
    station: field(r, 'STATION_CALLSIGN'),
    operator: field(r, 'OPERATOR'),
    date: field(r, 'QSO_DATE') ?? '',
    time: field(r, 'TIME_ON') ?? '',
    mode: field(r, 'MODE') ?? '',
    submode: field(r, 'SUBMODE'),
    band: field(r, 'BAND'),
    freq: field(r, 'FREQ'),
    grid: field(r, 'GRIDSQUARE'),
    ...(options.extended ? extended(r) : {}),
  };
}

const EXTENDED: ReadonlyArray<[keyof QsoInput, string]> = [
  ['propMode', 'PROP_MODE'],
  ['satName', 'SAT_NAME'],
  ['potaRef', 'POTA_REF'],
  ['sotaRef', 'SOTA_REF'],
  ['wwffRef', 'WWFF_REF'],
  ['iota', 'IOTA'],
  ['sig', 'SIG'],
  ['sigInfo', 'SIG_INFO'],
  ['state', 'STATE'],
  ['cnty', 'CNTY'],
  ['txPwr', 'TX_PWR'],
  ['myGrid', 'MY_GRIDSQUARE'],
  ['bandRx', 'BAND_RX'],
  ['myPotaRef', 'MY_POTA_REF'],
  ['mySotaRef', 'MY_SOTA_REF'],
  ['myWwffRef', 'MY_WWFF_REF'],
];

/** Extended optional fields (radio-kit FR-010): keys appear only when the record has a value. */
function extended(r: AdifRecord): Partial<QsoInput> {
  const out: Partial<Record<keyof QsoInput, string>> = {};
  for (const [key, adif] of EXTENDED) {
    const v = field(r, adif);
    if (v !== undefined) out[key] = v;
  }
  return out;
}
