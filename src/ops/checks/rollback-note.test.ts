/** The rollback-note rule for pull requests (Worked All 009 T010; research R10). */
import { describe, expect, it } from 'vitest';
import { rollbackNoteProblems, rollbackSection } from '../index.js';

const watched = [/^migrations\//, /^scripts\//, /^\.github\/workflows\//, /^wrangler\.jsonc\.example$/];

describe('rollbackNoteProblems', () => {
  it('passes when no watched path changed', () => {
    expect(rollbackNoteProblems({ changed: ['apps/web/src/a.tsx', 'docs/x.md'], body: '', watched })).toEqual([]);
  });

  it('passes with a Rollback heading that has text, or a Rollback line', () => {
    expect(rollbackNoteProblems({ changed: ['migrations/0007_x.sql'], body: 'Adds a table.\n\n## Rollback\n\nRestore the bookmark.\n', watched })).toEqual([]);
    expect(rollbackNoteProblems({ changed: ['scripts/setup.ts'], body: 'Rollback: revert the commit.', watched })).toEqual([]);
    expect(rollbackNoteProblems({ changed: ['scripts/setup.ts'], body: '### rollback\nrevert', watched })).toEqual([]);
  });

  it('fails naming the paths when the note is missing or empty', () => {
    const [p] = rollbackNoteProblems({ changed: ['migrations/0007_x.sql', '.github/workflows/ci.yml', 'README.md'], body: 'No note.', watched });
    expect(p).toMatch(/migrations\/0007_x\.sql, \.github\/workflows\/ci\.yml/);
    expect(p).not.toMatch(/README/);
    expect(p).toMatch(/no "Rollback"/);
    const [q] = rollbackNoteProblems({ changed: ['wrangler.jsonc.example'], body: '## Rollback\n<!-- describe -->\n## Next', watched });
    expect(q).toMatch(/empty/);
  });
});

describe('rollbackSection', () => {
  it('returns the section text up to the next heading, without comments', () => {
    expect(rollbackSection('## Rollback\n<!-- hint -->\nRevert.\n## Other\nx')).toBe('Revert.');
    expect(rollbackSection('nothing')).toBeNull();
  });
});
