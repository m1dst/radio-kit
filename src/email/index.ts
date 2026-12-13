/**
 * HTML email building blocks (pure; Node, Workers and browsers). Each returns a string of
 * table-based, inline-styled HTML that mail clients agree on: Gmail, Outlook (web and Windows
 * desktop), Yahoo and Apple Mail. No SVG, scripts, web fonts or external style sheets; pictures are
 * absolute PNG/JPEG URLs with a size and alt text; every figure is text.
 *
 * The caller escapes its own text with `escapeHtml` before passing it as HTML (`body` arguments);
 * plain-text arguments (`title`, `label`, …) are escaped here.
 */

/** The colours an email uses. Choose pairs that meet WCAG AA, and that stay readable when a client darkens them. */
export interface EmailTheme {
  /** The header band and buttons. */
  brand: string;
  /** Text on `brand`. */
  onBrand: string;
  /** Card edges and stat figures. */
  accent: string;
  text: string;
  muted: string;
  /** Behind the column. */
  page: string;
  /** Cards. */
  card: string;
  /** The empty part of a progress bar. */
  track: string;
}

/** The font stack: system fonts only (no web fonts). */
export const EMAIL_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Escapes text for HTML content and double- or single-quoted attributes. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * A whole email document: a 600 px centred column that shrinks to the screen. `body` is the column's
 * rows (`<tr>…</tr>`), as the blocks below return them. The preheader is the line clients show beside
 * the subject; it is hidden in the message.
 */
export function shell({
  title,
  preheader,
  body,
  theme,
  lang = 'en-GB',
}: {
  title: string;
  preheader: string;
  body: string;
  theme: EmailTheme;
  lang?: string;
}): string {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(title)}</title>
<style>
@media only screen and (max-width: 620px) { .wa-col { width: 100% !important; } .wa-pad { padding-left: 16px !important; padding-right: 16px !important; } .wa-tile { display: block !important; width: 100% !important; } }
</style>
</head>
<body style="margin:0;padding:0;background:${theme.page};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${theme.page};">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${theme.page};">
<tr><td align="center" style="padding:16px 8px;">
<table role="presentation" class="wa-col" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;font-family:${EMAIL_FONT};color:${theme.text};">
${body}
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** The header band: a logo (or the name as text), a title and a subtitle, on the brand colour. */
export function headerBand({
  title,
  subtitle,
  logo,
  name,
  theme,
}: {
  title: string;
  subtitle: string;
  logo?: { src: string; width: number; height: number; alt: string };
  name?: string;
  theme: EmailTheme;
}): string {
  const mark = logo
    ? `<img src="${escapeHtml(logo.src)}" width="${logo.width}" height="${logo.height}" alt="${escapeHtml(logo.alt)}" style="display:block;border:0;outline:none;">`
    : name
      ? `<div style="font-size:15px;font-weight:bold;color:${theme.onBrand};">${escapeHtml(name)}</div>`
      : '';
  return `<tr><td class="wa-pad" style="background:${theme.brand};color:${theme.onBrand};padding:24px 28px;border-radius:8px 8px 0 0;">
${mark}
<div style="font-size:26px;line-height:32px;font-weight:bold;margin-top:${mark ? 12 : 0}px;color:${theme.onBrand};">${escapeHtml(title)}</div>
<div style="font-size:15px;line-height:22px;color:${theme.onBrand};">${escapeHtml(subtitle)}</div>
</td></tr>`;
}

/** A row of stat tiles: a big figure, a label and an optional note ("▲ 12%"), each as text. */
export function statTiles(tiles: readonly { figure: string; label: string; note?: string }[], theme: EmailTheme): string {
  const width = Math.floor(100 / Math.max(1, tiles.length));
  const cells = tiles
    .map(
      (
        t,
      ) => `<td class="wa-tile" width="${width}%" align="center" valign="top" style="padding:16px 8px;background:${theme.card};border:1px solid ${theme.track};">
<div style="font-size:30px;line-height:36px;font-weight:bold;color:${theme.accent};">${escapeHtml(t.figure)}</div>
<div style="font-size:14px;line-height:20px;color:${theme.text};">${escapeHtml(t.label)}</div>${
        t.note ? `\n<div style="font-size:13px;line-height:18px;color:${theme.muted};">${escapeHtml(t.note)}</div>` : ''
      }
</td>`,
    )
    .join('\n');
  return `<tr><td style="padding:12px 0 0 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
${cells}
</tr></table>
</td></tr>`;
}

/** A white card with a coloured left edge, an emoji marker and a heading; `body` is HTML. */
export function card({ emoji, heading, body, theme }: { emoji?: string; heading: string; body: string; theme: EmailTheme }): string {
  return `<tr><td style="padding:12px 0 0 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${theme.card};border-left:4px solid ${theme.accent};">
<tr><td class="wa-pad" style="padding:16px 20px;font-size:15px;line-height:22px;color:${theme.text};">
<div style="font-size:18px;line-height:24px;font-weight:bold;margin:0 0 8px 0;color:${theme.text};">${emoji ? `${escapeHtml(emoji)} ` : ''}${escapeHtml(heading)}</div>
${body}
</td></tr>
</table>
</td></tr>`;
}

/** A progress bar drawn with table cells (works in Outlook on Windows too). */
export function progressBar(percent: number, theme: EmailTheme): string {
  const p = Math.round(Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0)));
  const done = p > 0 ? `<td width="${p}%" height="8" style="background:${theme.accent};font-size:0;line-height:0;">&nbsp;</td>` : '';
  const rest = p < 100 ? `<td width="${100 - p}%" height="8" style="background:${theme.track};font-size:0;line-height:0;">&nbsp;</td>` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 8px 0;"><tr>${done}${rest}</tr></table>`;
}

/** A "bulletproof" button: a padded table cell link, with a VML round rectangle for Outlook on Windows. */
export function button({ href, label, theme }: { href: string; label: string; theme: EmailTheme }): string {
  const h = escapeHtml(href);
  const l = escapeHtml(label);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0;"><tr><td>
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${h}" style="height:40px;v-text-anchor:middle;width:240px;" arcsize="10%" stroke="f" fillcolor="${theme.brand}"><w:anchorlock/><center style="color:${theme.onBrand};font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${l}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${h}" style="display:inline-block;background:${theme.brand};color:${theme.onBrand};font-size:15px;font-weight:bold;line-height:20px;text-decoration:none;padding:10px 20px;border-radius:4px;">${l}</a><!--<![endif]-->
</td></tr></table>`;
}

/** Gmail clips a message's HTML beyond about 102 KB. */
export const EMAIL_MAX_BYTES = 102_400;

/**
 * Throws when `html` uses something mail clients drop or block: SVG, scripts, linked style sheets,
 * `@import`, pictures that aren't absolute http(s) URLs with a width, height and alt, or a size
 * Gmail clips.
 */
export function assertEmailSafe(html: string): void {
  if (new TextEncoder().encode(html).length > EMAIL_MAX_BYTES) throw new Error('The email is over 100 KB: Gmail would clip it.');
  if (/<svg[\s>]/i.test(html)) throw new Error('The email uses SVG, which Gmail and Outlook block.');
  if (/<script[\s>]/i.test(html)) throw new Error('The email has a script.');
  if (/<link[\s>]/i.test(html)) throw new Error('The email has a link element (style sheets must be inline).');
  if (/@import/i.test(html)) throw new Error('The email uses @import.');
  for (const img of html.match(/<img\b[^>]*>/gi) ?? []) {
    if (!/\swidth="\d+"/.test(img) || !/\sheight="\d+"/.test(img) || !/\salt="[^"]*"/.test(img))
      throw new Error(`A picture needs width, height and alt: ${img}`);
    if (!/\ssrc="https?:\/\//i.test(img)) throw new Error(`A picture must have an absolute http(s) address: ${img}`);
  }
}

/**
 * A PNG's or baseline/progressive JPEG's pixel size, for an `<img>`'s width and height; null for
 * anything else (WebP is left out of emails: Outlook on Windows doesn't show it).
 */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const b = bytes;
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const u32 = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
    const width = u32(16);
    const height = u32(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (b[i + 5]! << 8) | b[i + 6]!;
        const width = (b[i + 7]! << 8) | b[i + 8]!;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}

/** Scales a size to fit `max` (width and height), never up. */
export function fitSize(size: { width: number; height: number }, max: { width: number; height: number }): { width: number; height: number } {
  const k = Math.min(1, max.width / size.width, max.height / size.height);
  return { width: Math.max(1, Math.round(size.width * k)), height: Math.max(1, Math.round(size.height * k)) };
}
