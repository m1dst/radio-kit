/**
 * `@sdarc/radio-kit/ops`: Node-side operations tooling for club installations. Requires the
 * optional peer dependency `wrangler`. Not for Worker code.
 */
export { openD1 } from './d1-binding.js';
export type { OpenD1Options, OpenD1Result } from './d1-binding.js';
export { DecryptError, decryptBackup, DEFAULT_MAGIC, encryptBackup, HEADER_BYTES, isEncrypted, MIN_PASSPHRASE, validatePassphrase } from './backup-crypto.js';
export { dumpDatabase, parseInsert, splitStatements, sqlLiteral, userTables, type SqlValue } from './sql-dump.js';
export { dropOrder } from './drop-order.js';
export { wranglerPersistDir, wranglerRunner, type WranglerResult, type WranglerRunner } from './wrangler-runner.js';
export {
  createBackup,
  d1DatabaseName,
  KIT_VERSION,
  manifestPathFor,
  migrationsOf,
  rowCounts,
  sha256,
  type BackupManifest,
  type BackupProduct,
  type CreateBackupOptions,
} from './backup.js';
export { restoreBackup, RestoreRefused, type RestoreOptions, type RestoreReport, type TargetClass } from './restore.js';
export { wranglerBinPath, wranglerRunnerFor, type WranglerRunOptions } from './wrangler-runner.js';
export { isValidCustomDomain, renderWranglerConfig, type RenderValues } from './config-render.js';
export { changedFiles, fileAtRevision, resolveBase, trackedFiles, type ChangedFile } from './git.js';
export { destructiveProblem, forwardOnlyProblems, migrationProblems, namingProblems, type MigrationCheckOptions } from './checks/migrations.js';
export { formatFinding, KIT_RULES, redact, scanFiles, scanText, type Finding, type PortabilityConfig, type PortabilityRule } from './checks/portability.js';
export { rollbackNoteProblems, rollbackSection } from './checks/rollback-note.js';
export {
  applyMigrations,
  CloudflareLimitError,
  d1Info,
  deployWorker,
  ensureD1,
  findD1,
  listD1,
  parseJsonOutput,
  parseWorkersDevUrl,
  pendingMigrations,
  putSecret,
  secretNames,
  timeTravelBookmark,
  whoami,
  type D1Info,
  type Env as WranglerEnv,
  type WhoAmI,
} from './cloudflare.js';
export { buildId, productVersion, type BuildIdOptions, type VersionOptions } from './version.js';
export { runSmoke, waitForHealthy, waitForVersion, type SmokeCheck, type SmokeResult, type WaitOptions } from './smoke.js';
export { kitPinProblems, type KitPinInput, type KitPinResult } from './kit-pin.js';
export {
  assertDatabaseOwner,
  assertInstallation,
  databaseOwner,
  databaseOwnerProblem,
  InstallationRefused,
  type DatabaseOwner,
  installationProblem,
  type QueryableD1,
} from './installation-guards.js';
export { duplicateProblems, normaliseCode, type AllowedCopy, type DuplicateFinding, type DuplicateOptions } from './no-duplicates.js';
export {
  API_RATE_LIMIT_DESCRIPTION,
  API_RATE_LIMIT_EXPRESSION,
  API_RATE_LIMIT_REQUESTS,
  apiRateLimitRule,
  describeRateLimit,
  ensureApiRateLimit,
  manualRateLimitSteps,
  zoneCandidates,
  type EnsureRateLimitOptions,
  type RateLimitResult,
  type RateLimitRule,
} from './rate-limit.js';
