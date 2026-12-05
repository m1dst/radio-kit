/** Address checks for club settings (Worked All 021; same rules as War Machines' `logo.ts`). */

/** A club or project website: an absolute http(s) URL of at most 200 characters, with a dotted host and no credentials. */
export function isValidClubUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 200) return false;
  try {
    const u = new URL(value);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && u.hostname.includes('.');
  } catch {
    return false;
  }
}

/** A contact email address of at most 100 characters (one @, no spaces or quotes, a dot after the @). */
export function isValidContactEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 100 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(value);
}
