/**
 * The no-duplicates scan (Worked All 018 R7; 001 T085; constitution VI): a product carries no
 * second copy of a kit file, or of a function the kit exports. A file is a copy when its name and
 * its code (comments and layout ignored) equal a kit source file's. A function is a copy when its
 * name and body equal an exported kit function's. Tests, fixtures, node_modules and dist are
 * skipped. Adapters a product keeps on purpose are listed with a reason.
 *
 * Uses the TypeScript compiler API, which both products and the kit already have.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import ts from 'typescript';

export interface AllowedCopy {
  /** Repository-relative product path. */
  path: string;
  /** A function name; without it the whole file is allowed. */
  name?: string;
  reason: string;
}

export interface DuplicateFinding {
  kind: 'file' | 'function';
  productPath: string;
  kitPath: string;
  name?: string;
}

export interface DuplicateOptions {
  kitRoot: string;
  productRoot: string;
  /** Repository-relative product files (for example the tracked files). */
  productFiles: string[];
  allowed?: AllowedCopy[];
}

const CODE = /\.tsx?$/;
const SKIPPED = /(^|\/)(node_modules|dist|fixtures|__snapshots__|__golden__|__characterisation__)\/|\.test\.tsx?$|\.d\.ts$/;

/** The code's tokens, joined by single spaces: comments and layout don't count. */
export function normaliseCode(text: string, tsx = false): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, tsx ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, text);
  const out: string[] = [];
  for (let k = scanner.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = scanner.scan()) out.push(scanner.getTokenText());
  return out
    .join(' ')
    .replace(/ ?; ?(?=}|$)/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
}

interface Fn {
  name: string;
  exported: boolean;
  body: string;
}

function functionsOf(path: string, text: string): Fn[] {
  const tsx = path.endsWith('.tsx');
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const isExported = (n: ts.Node) => ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const fns: Fn[] = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name && st.body)
      fns.push({ name: st.name.text, exported: isExported(st), body: normaliseCode(st.getText(sf).slice(st.body.getStart(sf) - st.getStart(sf)), tsx) });
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)))
          fns.push({ name: d.name.text, exported: isExported(st), body: normaliseCode(d.initializer.body.getText(sf), tsx) });
  }
  return fns;
}

function kitSources(kitRoot: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(relative(kitRoot, p).replace(/\\/g, '/'));
    }
  };
  walk(join(kitRoot, 'src'));
  return out.filter((p) => CODE.test(p) && !SKIPPED.test(p));
}

export function duplicateProblems(o: DuplicateOptions): DuplicateFinding[] {
  for (const a of o.allowed ?? []) if (!a.reason?.trim()) throw new Error(`Allowed copy ${a.path}${a.name ? `#${a.name}` : ''} needs a reason`);
  const allowedFile = new Set((o.allowed ?? []).filter((a) => !a.name).map((a) => a.path));
  const allowedFn = new Set((o.allowed ?? []).filter((a) => a.name).map((a) => `${a.path}#${a.name}`));

  const kitFiles = new Map<string, { path: string; code: string }[]>();
  const kitFns = new Map<string, { path: string; body: string }[]>();
  for (const p of kitSources(o.kitRoot)) {
    const text = readFileSync(join(o.kitRoot, p), 'utf8');
    const list = kitFiles.get(basename(p)) ?? [];
    list.push({ path: p, code: normaliseCode(text, p.endsWith('.tsx')) });
    kitFiles.set(basename(p), list);
    for (const f of functionsOf(p, text).filter((f) => f.exported)) kitFns.set(f.name, [...(kitFns.get(f.name) ?? []), { path: p, body: f.body }]);
  }

  const found: DuplicateFinding[] = [];
  for (const raw of [...o.productFiles].sort()) {
    const p = raw.replace(/\\/g, '/');
    if (!CODE.test(p) || SKIPPED.test(p) || allowedFile.has(p)) continue;
    const text = readFileSync(join(o.productRoot, p), 'utf8');
    const twin = kitFiles.get(basename(p))?.find((k) => k.code === normaliseCode(text, p.endsWith('.tsx')));
    if (twin) {
      found.push({ kind: 'file', productPath: p, kitPath: twin.path });
      continue;
    }
    for (const f of functionsOf(p, text)) {
      if (allowedFn.has(`${p}#${f.name}`)) continue;
      const k = kitFns.get(f.name)?.find((k) => k.body === f.body);
      if (k) found.push({ kind: 'function', productPath: p, kitPath: k.path, name: f.name });
    }
  }
  return found;
}
