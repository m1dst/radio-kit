/**
 * `@sdarc/radio-kit/dxcc`: AD1C country-file parsing, lookup, WPX prefixes and compiled tables
 * (contracts/dxcc.md), plus version diffs and update checks (001 T042/T043).
 */
export * from './types.js';
export { parseCountryFile } from './parse.js';
export { lookup } from './lookup.js';
export { wpxPrefix } from './wpx.js';
export { compileCountryTable, loadCompiledTable } from './compile.js';
export { diffCountryFiles, mergeDiffs } from './diff.js';
export type { ContinentMove, CountryFileDiff, DiffSection, EntityChange } from './diff.js';
export {
  checkForUpdate,
  checkSanity,
  DEFAULT_COUNTRY_FILE_URL,
  fetchCountryFile,
  isNewer,
  MIN_ALIAS_RATIO,
  MIN_ENTITY_RATIO,
  peekVersionMarker,
} from './update.js';
export type { FetchOptions, FetchRejectReason, FetchResult, SanityFailure, UpdateRejectReason, UpdateResult } from './update.js';
export { mergeCompiledTables, splitCountryFile } from './split.js';
export { buildCorpus, runCorpus, SPECIAL_CASES } from './corpus.js';
export type { Corpus, CorpusCall, CorpusExpectation, CorpusReport, SpecialCase } from './corpus.js';
