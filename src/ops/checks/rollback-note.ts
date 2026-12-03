/**
 * The rollback-note rule (Worked All 009 research R10; re-derived from War Machines'
 * `scripts/check-rollback-note.ts`): a pull request that changes watched paths (migrations,
 * scripts, workflows, the config template) says how to roll back, in a "Rollback" heading with
 * text or a "Rollback: …" line in its description.
 */

/** The text under a "Rollback" heading (to the next heading), comments removed; null if none. */
export function rollbackSection(body: string): string | null {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s+Rollback\b/i.test(l.trim()));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,6}\s/.test(l.trim()));
  return (end < 0 ? rest : rest.slice(0, end))
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

function rollbackLine(body: string): boolean {
  return body.split(/\r?\n/).some((l) => /^\s*(?:[-*]\s*)?\**Rollback\**\s*:\s*\S/i.test(l));
}

export function rollbackNoteProblems(o: { changed: string[]; body: string; watched: RegExp[] }): string[] {
  const hits = o.changed.filter((p) => o.watched.some((r) => r.test(p)));
  if (!hits.length) return [];
  if (rollbackLine(o.body)) return [];
  const section = rollbackSection(o.body);
  if (section) return [];
  const list = hits.slice(0, 10).join(', ') + (hits.length > 10 ? `, … (${hits.length} files)` : '');
  return [
    section === null
      ? `This pull request changes ${list} but its description has no "Rollback" note (a "## Rollback" section or a "Rollback: …" line).`
      : `This pull request changes ${list} but its "Rollback" section is empty.`,
  ];
}
