/**
 * A product's identity (001 contracts/product-identity.md). The kit has **no defaults**: each
 * product passes every field. Two products in one Cloudflare account must differ in `productId`,
 * `keyPrefix`, `cryptoDomain`, `sessionCookie` and `manifestDir`. Changing an identity after the
 * first deployment locks people out; War Machines' values are frozen.
 */
export interface ProductIdentity {
  /** `[a-z][a-z0-9-]{2,30}` */
  productId: string;
  displayName: string;
  /** Two upper-case letters shown before every access key and recovery code, e.g. `WA`. */
  keyPrefix: string;
  /** Domain-separation root for verifiers: `<cryptoDomain>/access-key/v1\0` etc. */
  cryptoDomain: string;
  /** Must start `__Host-`. */
  sessionCookie: string;
  /** Root of the client-address hash salt when no `IP_HASH_SALT` secret is set. */
  ipHashFallbackSaltRoot: string;
  /** Installation manifest directory, starting with `.`. */
  manifestDir: string;
  backup: { extension: string; cryptoDomain: string; magic: string };
  /** Prefix for the browser storage keys the web module uses (`<prefix>rememberedKey.v1`). */
  webStoragePrefix: string;
}

const SLUG = /^[a-z][a-z0-9-]{2,30}$/;

export function defineProductIdentity(i: ProductIdentity): Readonly<ProductIdentity> {
  const problems: string[] = [];
  const str = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (typeof i.productId !== 'string' || !SLUG.test(i.productId)) problems.push('productId must match [a-z][a-z0-9-]{2,30}');
  if (!str(i.displayName)) problems.push('displayName is required');
  if (typeof i.keyPrefix !== 'string' || !/^[A-Z]{2}$/.test(i.keyPrefix)) problems.push('keyPrefix must be 2 upper-case letters');
  if (typeof i.cryptoDomain !== 'string' || !SLUG.test(i.cryptoDomain)) problems.push('cryptoDomain must match [a-z][a-z0-9-]{2,30}');
  if (typeof i.sessionCookie !== 'string' || !/^__Host-[A-Za-z0-9_-]+$/.test(i.sessionCookie)) problems.push('sessionCookie must start __Host-');
  if (!str(i.ipHashFallbackSaltRoot)) problems.push('ipHashFallbackSaltRoot is required');
  if (typeof i.manifestDir !== 'string' || !/^\.[a-z0-9-]+$/.test(i.manifestDir)) problems.push('manifestDir must start with .');
  if (!i.backup || typeof i.backup.extension !== 'string' || !/^\.[a-z0-9]+$/.test(i.backup.extension)) problems.push('backup.extension must start with .');
  if (!i.backup || !str(i.backup.cryptoDomain)) problems.push('backup.cryptoDomain is required');
  if (!i.backup || !str(i.backup.magic)) problems.push('backup.magic is required');
  if (!str(i.webStoragePrefix)) problems.push('webStoragePrefix is required');
  if (problems.length) throw new Error(`Invalid product identity: ${problems.join('; ')}`);
  return Object.freeze({ ...i, backup: Object.freeze({ ...i.backup }) });
}

/** The values that decide which product a key, cookie, verifier, record or backup belongs to (Worked All 018 R8). */
const DISTINGUISHING: readonly [string, (i: ProductIdentity) => string][] = [
  ['productId', (i) => i.productId],
  ['keyPrefix', (i) => i.keyPrefix],
  ['cryptoDomain', (i) => i.cryptoDomain],
  ['sessionCookie', (i) => i.sessionCookie],
  ['manifestDir', (i) => i.manifestDir],
  ['backup.extension', (i) => i.backup.extension],
  ['backup.cryptoDomain', (i) => i.backup.cryptoDomain],
  ['backup.magic', (i) => i.backup.magic],
];

/**
 * The distinguishing values two products share (001 contracts/product-identity.md rule 1). Empty
 * when they can live side by side in one Cloudflare account. Only exact matches count.
 */
export function identityClashes(a: ProductIdentity, b: ProductIdentity): { field: string; value: string }[] {
  return DISTINGUISHING.filter(([, get]) => get(a) === get(b)).map(([field, get]) => ({ field, value: get(a) }));
}

export function assertNoIdentityClash(a: ProductIdentity, b: ProductIdentity): void {
  const c = identityClashes(a, b);
  if (c.length) throw new Error(`Product identities clash: ${c.map((x) => `${x.field}=${JSON.stringify(x.value)}`).join(', ')}`);
}
