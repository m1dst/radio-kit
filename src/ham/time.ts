/** UTC date/time helpers. All instants are integer Unix seconds. */

export type MonthId = string; // "YYYY-MM"

const MIN_YEAR = 1990;
const MAX_YEAR = 2100;

/**
 * Parses ADIF QSO_DATE (YYYYMMDD) + TIME_ON (HHMM or HHMMSS) as UTC.
 * HHMM implies seconds = 00 (clarification C-8). Returns null for invalid values.
 */
export function parseAdifDateTime(date: string | undefined, time: string | undefined): number | null {
  if (!date || !time) return null;
  const d = date.trim();
  const t = time.trim();
  if (!/^\d{8}$/.test(d) || !/^(\d{4}|\d{6})$/.test(t)) return null;
  const year = Number(d.slice(0, 4));
  const month = Number(d.slice(4, 6));
  const day = Number(d.slice(6, 8));
  const hour = Number(t.slice(0, 2));
  const minute = Number(t.slice(2, 4));
  const second = t.length === 6 ? Number(t.slice(4, 6)) : 0;
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(ms);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return ms / 1000;
}

/** Formats a Unix-seconds instant as `YYYYMMDDTHHMMSS` (UTC). */
export function compactUtc(epochSeconds: number): string {
  const iso = new Date(epochSeconds * 1000).toISOString(); // 2026-11-02T12:39:00.000Z
  return iso.slice(0, 4) + iso.slice(5, 7) + iso.slice(8, 10) + 'T' + iso.slice(11, 13) + iso.slice(14, 16) + iso.slice(17, 19);
}

export function isoUtc(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().replace('.000Z', 'Z');
}

export function monthIdOf(epochSeconds: number): MonthId {
  return new Date(epochSeconds * 1000).toISOString().slice(0, 7);
}

export function isMonthId(id: string): boolean {
  return monthWindow(id) !== null;
}

/** Half-open UTC window `[start, end)` for a month id, or null if malformed. */
export function monthWindow(id: string): { start: number; end: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(id);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12) return null;
  return { start: Date.UTC(year, month - 1, 1) / 1000, end: Date.UTC(year, month, 1) / 1000 };
}

export function addMonths(id: MonthId, delta: number): MonthId {
  const w = monthWindow(id);
  if (!w) throw new Error(`Invalid month id: ${id}`);
  const d = new Date(w.start * 1000);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

export const SECONDS_PER_DAY = 86_400;
