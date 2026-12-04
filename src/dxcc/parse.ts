/**
 * Parser for AD1C country files (`cty.dat` family; contracts/dxcc.md "File grammar").
 * Port of an earlier club codebase's PrefixProcessorService with its gaps fixed: position and UTC
 * overrides are honoured, the `=VER` marker is a version, not a callsign, and malformed input
 * throws a CountryFileError with a line number instead of being silently skipped.
 */
import { CONTINENTS, CountryFileError, type Alias, type AliasOverrides, type Continent, type CountryFile, type Entity } from './types.js';

const VERSION_RE = /^VER(\d{4})(\d{2})(\d{2})$/;
const PLAIN_RE = /^=?[A-Z0-9/]+$/;
const ALIAS_RE = /^(=?)([A-Z0-9/]+)((?:\(\d+\)|\[\d+\]|<-?[\d.]+\/-?[\d.]+>|\{[A-Z]{2}\}|~-?[\d.]+~)*)$/;

function num(text: string, line: number, what: string): number {
  const n = Number(text.trim());
  if (text.trim() === '' || !Number.isFinite(n)) throw new CountryFileError(line, `${what} is not a number: "${text.trim()}"`);
  return n;
}

function zone(text: string, line: number, what: string, max: number): number {
  const n = num(text, line, what);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new CountryFileError(line, `${what} must be 1–${max}, got ${text.trim()}`);
  return n;
}

function continent(text: string, line: number): Continent {
  const c = text.trim().toUpperCase();
  if (!(CONTINENTS as readonly string[]).includes(c)) throw new CountryFileError(line, `unknown continent "${text.trim()}"`);
  return c as Continent;
}

function parseOverrides(text: string, line: number): AliasOverrides {
  const o: AliasOverrides = {};
  for (const m of text.matchAll(/\((\d+)\)|\[(\d+)\]|<(-?[\d.]+)\/(-?[\d.]+)>|\{([A-Z]{2})\}|~(-?[\d.]+)~/g)) {
    if (m[1] !== undefined) o.cqZone = zone(m[1], line, 'CQ zone override', 40);
    else if (m[2] !== undefined) o.ituZone = zone(m[2], line, 'ITU zone override', 90);
    else if (m[3] !== undefined && m[4] !== undefined) {
      o.lat = num(m[3], line, 'latitude override');
      o.lon = -num(m[4], line, 'longitude override');
    } else if (m[5] !== undefined) o.continent = continent(m[5], line);
    else if (m[6] !== undefined) o.utcOffset = -num(m[6], line, 'UTC offset override');
  }
  return o;
}

export function parseCountryFile(text: string, opts: { source: string }): CountryFile {
  const entities: Entity[] = [];
  const aliases = new Map<string, Alias>();
  const exactCalls = new Map<string, Alias>();
  let version: CountryFile['version'] = null;
  let current = -1;
  let open = false; // inside an alias list that has not seen ';'
  let openedAt = 0;
  const primaries = new Set<string>();

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i]!;
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;

    if (!open) {
      // Header: eight ':'-terminated fields.
      const fields = line.split(':');
      if (fields.length !== 9 || fields[8]!.trim() !== '') throw new CountryFileError(lineNo, 'entity header must have eight ":"-terminated fields');
      const primaryRaw = fields[7]!.trim();
      if (!primaryRaw) throw new CountryFileError(lineNo, 'missing primary prefix');
      const waeOnly = primaryRaw.startsWith('*');
      const primaryPrefix = waeOnly ? primaryRaw.slice(1) : primaryRaw;
      if (primaries.has(primaryPrefix)) throw new CountryFileError(lineNo, `duplicate primary prefix "${primaryPrefix}"`);
      primaries.add(primaryPrefix);
      entities.push({
        primaryPrefix,
        name: fields[0]!.trim(),
        waeOnly,
        cqZone: zone(fields[1]!, lineNo, 'CQ zone', 40),
        ituZone: zone(fields[2]!, lineNo, 'ITU zone', 90),
        continent: continent(fields[3]!, lineNo),
        lat: num(fields[4]!, lineNo, 'latitude'),
        lon: -num(fields[5]!, lineNo, 'longitude'),
        utcOffset: -num(fields[6]!, lineNo, 'UTC offset'),
        dxcc: null,
      });
      current = entities.length - 1;
      open = true;
      openedAt = lineNo;
      continue;
    }

    // Alias continuation line(s): comma-separated, the list ends with ';'.
    if (/:\s*$/.test(line)) throw new CountryFileError(lineNo, `alias list started on line ${openedAt} is not terminated with ";"`);
    const ends = line.endsWith(';');
    const body = ends ? line.slice(0, -1) : line;
    for (const part of body.split(',')) {
      const token = part.trim().toUpperCase();
      if (token === '') continue;
      // Fast path: most aliases are a bare prefix (or =CALL) with no overrides.
      let exact: boolean;
      let name: string;
      let overrides: AliasOverrides;
      if (PLAIN_RE.test(token)) {
        exact = token.charCodeAt(0) === 61; // '='
        name = exact ? token.slice(1) : token;
        overrides = {};
      } else {
        const m = ALIAS_RE.exec(token);
        if (!m) throw new CountryFileError(lineNo, `malformed alias "${part.trim()}"`);
        exact = m[1] === '=';
        name = m[2]!;
        overrides = m[3] ? parseOverrides(m[3], lineNo) : {};
      }
      if (exact) {
        const v = VERSION_RE.exec(name);
        if (v) {
          version = { id: name, date: `${v[1]}-${v[2]}-${v[3]}` };
          continue;
        }
        if (!exactCalls.has(name)) exactCalls.set(name, { entity: current, overrides });
      } else if (!aliases.has(name)) {
        aliases.set(name, { entity: current, overrides });
      }
    }
    if (ends) open = false;
  }
  if (open) throw new CountryFileError(lines.length, `alias list started on line ${openedAt} is not terminated with ";"`);
  return { source: opts.source, version, entities, aliases, exactCalls };
}
