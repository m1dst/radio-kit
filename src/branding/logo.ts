/**
 * Club logo (a site setting): an optional per-installation image, stored as a base64 data URI and
 * shown in the site header. Raster formats only (no SVG), so a stored image can never carry script.
 * The type is judged from the bytes, never the file name. Moved here from War Machines
 * (`packages/shared/src/logo.ts`) so both sites share one copy (Worked All 021).
 */
export const CLUB_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ClubLogoType = (typeof CLUB_LOGO_TYPES)[number];

/** Decoded size limit; keeps the stored SQL statement well under D1's 100 KB statement limit. */
export const CLUB_LOGO_MAX_BYTES = 60_000;

/** Image type from the file's magic bytes, or null if it is not PNG, JPEG or WebP. */
export function sniffImageType(b: Uint8Array): ClubLogoType | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a)
    return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return 'image/webp';
  return null;
}

/** True when the bytes look like SVG or other XML text (refused with its own message). */
function looksLikeSvg(b: Uint8Array): boolean {
  const head = new TextDecoder()
    .decode(b.subarray(0, 512))
    .replace(/^\u{FEFF}/u, '')
    .trimStart()
    .toLowerCase();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')) || head.startsWith('<!doctype svg');
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export type LogoCheck = { ok: true; type: ClubLogoType; bytes: Uint8Array } | { ok: false; reason: string };

/** Validates image bytes for use as the club logo; `reason` completes "The logo …". */
export function checkLogoBytes(bytes: Uint8Array): LogoCheck {
  const type = sniffImageType(bytes);
  if (!type) {
    if (looksLikeSvg(bytes)) return { ok: false, reason: 'is an SVG; use a PNG, JPEG or WebP image (SVG can carry scripts)' };
    return { ok: false, reason: 'must be a PNG, JPEG or WebP image' };
  }
  if (bytes.length > CLUB_LOGO_MAX_BYTES)
    return {
      ok: false,
      reason: `is ${bytes.length.toLocaleString('en-GB')} bytes; the limit is ${CLUB_LOGO_MAX_BYTES.toLocaleString('en-GB')} (resize or compress it)`,
    };
  return { ok: true, type, bytes };
}

/** Builds the stored data URI for validated logo bytes. */
export function logoDataUri(type: ClubLogoType, bytes: Uint8Array): string {
  return `data:${type};base64,${toBase64(bytes)}`;
}

/** Parses and re-validates a stored logo data URI (the declared type must match the bytes). */
export function parseLogoDataUri(value: unknown): LogoCheck {
  if (typeof value !== 'string') return { ok: false, reason: 'must be a data URI string' };
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!m) return { ok: false, reason: 'must be a base64 PNG, JPEG or WebP data URI' };
  const bytes = fromBase64(m[2]!);
  if (!bytes) return { ok: false, reason: 'has invalid base64 data' };
  const check = checkLogoBytes(bytes);
  if (check.ok && check.type !== m[1]) return { ok: false, reason: `declares ${m[1]} but contains ${check.type}` };
  return check;
}
