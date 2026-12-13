import { describe, expect, it } from 'vitest';
import { assertEmailSafe, button, card, escapeHtml, headerBand, progressBar, shell, statTiles, type EmailTheme } from './index.js';

const theme: EmailTheme = {
  brand: '#0b2a4a',
  onBrand: '#ffffff',
  accent: '#1474c4',
  text: '#1a1a1a',
  muted: '#55606b',
  page: '#eef2f6',
  card: '#ffffff',
  track: '#dde4ec',
};

describe('escapeHtml', () => {
  it('escapes the five characters that matter in text and attributes', () => {
    expect(escapeHtml(`<b class="x">Tom & Jerry's</b>`)).toBe('&lt;b class=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/b&gt;');
  });
});

describe('shell', () => {
  const html = shell({ title: 'Weekly <news>', preheader: 'Hello & welcome', body: '<tr><td>x</td></tr>', theme });

  it('is a whole document with the colour-scheme meta and a 600 px presentation table', () => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain('<title>Weekly &lt;news&gt;</title>');
    expect(html).toMatch(/<table role="presentation"[^>]*width="600"/);
    expect(html).toContain('<tr><td>x</td></tr>');
  });

  it('hides the preheader but keeps it as text', () => {
    expect(html).toContain('Hello &amp; welcome');
    expect(html).toMatch(/display:none[^"]*"[^>]*>Hello &amp; welcome/);
  });

  it('passes its own safety check', () => {
    expect(() => assertEmailSafe(html)).not.toThrow();
  });
});

describe('blocks', () => {
  it('headerBand shows a logo with size and alt, or the name as text', () => {
    const withLogo = headerBand({
      title: 'This week',
      subtitle: '1–7 March',
      logo: { src: 'https://x.example/logo.png', width: 48, height: 48, alt: 'Our club' },
      theme,
    });
    expect(withLogo).toContain('<img src="https://x.example/logo.png" width="48" height="48" alt="Our club"');
    const without = headerBand({ title: 'This week', subtitle: '1–7 March', name: 'Our <club>', theme });
    expect(without).toContain('Our &lt;club&gt;');
    expect(without).not.toContain('<img');
  });

  it('statTiles puts each figure in text, with its note', () => {
    const t = statTiles(
      [
        { figure: '1,234', label: 'Contacts', note: '▲ 12%' },
        { figure: '9', label: 'Members' },
      ],
      theme,
    );
    expect(t).toContain('1,234');
    expect(t).toContain('Contacts');
    expect(t).toContain('▲ 12%');
    expect(t).toContain('Members');
  });

  it('card has an emoji heading and the given body', () => {
    const c = card({ emoji: '📈', heading: 'On the move', body: '<p>G4TST up 3</p>', theme });
    expect(c).toContain('📈');
    expect(c).toContain('On the move');
    expect(c).toContain('<p>G4TST up 3</p>');
    expect(c).toContain(`border-left:4px solid ${theme.accent}`);
  });

  it('progressBar clamps to 0–100 and uses table cells with percentage widths', () => {
    expect(progressBar(150, theme)).toContain('width="100%"');
    expect(progressBar(-5, theme)).not.toMatch(/width="-/);
    const p = progressBar(40, theme);
    expect(p).toContain('width="40%"');
    expect(p).toContain('width="60%"');
  });

  it('button is a padded table cell link with a VML version for Outlook', () => {
    const b = button({ href: 'https://x.example/a?b=1&c=2', label: 'See the leaderboard', theme });
    expect(b).toContain('href="https://x.example/a?b=1&amp;c=2"');
    expect(b).toContain('See the leaderboard');
    expect(b).toContain('<!--[if mso]>');
    expect(b).toContain('v:roundrect');
  });
});

describe('assertEmailSafe', () => {
  it.each([
    ['<svg></svg>', /SVG/],
    ['<script>x</script>', /script/],
    ['<link rel="stylesheet" href="x">', /link/],
    ['<style>@import url(x);</style>', /@import/],
    ['<img src="https://x/a.png" alt="a">', /width, height and alt/],
    ['<img src="data:image/png;base64,AA" width="1" height="1" alt="">', /absolute/],
  ])('refuses %s', (html, why) => {
    expect(() => assertEmailSafe(html)).toThrow(why);
  });

  it('refuses a document over 100 KB, which Gmail clips', () => {
    expect(() => assertEmailSafe('x'.repeat(102_401))).toThrow(/100 KB/);
  });
});
