import { describe, expect, it } from 'vitest';
import { CLUB_LOGO_MAX_BYTES, checkLogoBytes, isValidClubUrl, isValidContactEmail, logoDataUri, parseLogoDataUri, sniffImageType } from './index.js';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (size = 64) => Uint8Array.from({ length: size }, (_, i) => PNG_SIG[i] ?? i % 251);
const jpeg = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const webp = () => Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const text = (s: string) => new TextEncoder().encode(s);

describe('club logo', () => {
  it('knows each allowed type by its bytes, whatever the file is called', () => {
    expect(sniffImageType(png())).toBe('image/png');
    expect(sniffImageType(jpeg())).toBe('image/jpeg');
    expect(sniffImageType(webp())).toBe('image/webp');
    expect(sniffImageType(text('GIF89a……'))).toBeNull();
  });

  it('refuses SVG with its own reason, and HTML or anything else', () => {
    const svg = checkLogoBytes(text('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>'));
    expect(svg).toEqual({ ok: false, reason: expect.stringMatching(/is an SVG/) });
    expect(checkLogoBytes(text('<svg/>'))).toMatchObject({ ok: false, reason: expect.stringMatching(/SVG/) });
    expect(checkLogoBytes(text('<!doctype html><html></html>'))).toEqual({ ok: false, reason: 'must be a PNG, JPEG or WebP image' });
  });

  it('accepts exactly the size limit and refuses one byte more', () => {
    expect(checkLogoBytes(png(CLUB_LOGO_MAX_BYTES)).ok).toBe(true);
    const over = checkLogoBytes(png(CLUB_LOGO_MAX_BYTES + 1));
    expect(over).toEqual({ ok: false, reason: 'is 60,001 bytes; the limit is 60,000 (resize or compress it)' });
  });

  it('round-trips a data URI and refuses one whose declared type differs from its bytes', () => {
    const uri = logoDataUri('image/png', png());
    const back = parseLogoDataUri(uri);
    expect(back.ok && back.type).toBe('image/png');
    expect(back.ok && [...back.bytes]).toEqual([...png()]);
    expect(parseLogoDataUri(uri.replace('image/png', 'image/jpeg'))).toEqual({ ok: false, reason: 'declares image/jpeg but contains image/png' });
    expect(parseLogoDataUri('data:image/svg+xml;base64,PHN2Zy8+')).toMatchObject({ ok: false });
    expect(parseLogoDataUri(42)).toMatchObject({ ok: false });
  });
});

describe('addresses', () => {
  it('accepts plain http(s) club websites only', () => {
    expect(isValidClubUrl('https://www.example.org')).toBe(true);
    expect(isValidClubUrl('http://club.example.org/path?q=1')).toBe(true);
    expect(isValidClubUrl('https://user:pass@example.org')).toBe(false);
    expect(isValidClubUrl('javascript:alert(1)')).toBe(false);
    expect(isValidClubUrl('ftp://example.org')).toBe(false);
    expect(isValidClubUrl('https://localhost')).toBe(false);
    expect(isValidClubUrl(`https://example.org/${'a'.repeat(200)}`)).toBe(false);
    expect(isValidClubUrl(null)).toBe(false);
  });

  it('accepts a plain contact email address', () => {
    expect(isValidContactEmail('organiser@example.org')).toBe(true);
    expect(isValidContactEmail('organiser@example')).toBe(false);
    expect(isValidContactEmail('two words@example.org')).toBe(false);
    expect(isValidContactEmail(`${'a'.repeat(95)}@example.org`)).toBe(false);
  });
});
