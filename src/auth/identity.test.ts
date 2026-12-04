/** `ProductIdentity` validation (001 T065; Worked All 004 T011). The kit has no defaults. */
import { describe, expect, it } from 'vitest';
import { assertNoIdentityClash, defineProductIdentity, identityClashes, type ProductIdentity } from './identity.js';
import { WAR_MACHINES_IDENTITY, WORKED_ALL_IDENTITY } from './identities.js';

const base: ProductIdentity = { ...WORKED_ALL_IDENTITY, backup: { ...WORKED_ALL_IDENTITY.backup } };

describe('defineProductIdentity', () => {
  it('accepts both products’ documented identities', () => {
    expect(defineProductIdentity(WAR_MACHINES_IDENTITY).keyPrefix).toBe('WM');
    expect(defineProductIdentity(WORKED_ALL_IDENTITY).sessionCookie).toBe('__Host-wa_session');
  });

  it.each([
    ['productId', { productId: 'X' }, /productId/],
    ['productId', { productId: 'Has Spaces' }, /productId/],
    ['keyPrefix', { keyPrefix: 'wa' }, /keyPrefix/],
    ['keyPrefix', { keyPrefix: 'WAX' }, /keyPrefix/],
    ['sessionCookie', { sessionCookie: 'wa_session' }, /sessionCookie/],
    ['cryptoDomain', { cryptoDomain: '' }, /cryptoDomain/],
    ['manifestDir', { manifestDir: 'wa' }, /manifestDir/],
    ['webStoragePrefix', { webStoragePrefix: '' }, /webStoragePrefix/],
    ['ipHashFallbackSaltRoot', { ipHashFallbackSaltRoot: '' }, /ipHashFallbackSaltRoot/],
  ])('rejects a bad %s', (_f, over, msg) => {
    expect(() => defineProductIdentity({ ...base, ...over } as ProductIdentity)).toThrow(msg);
  });

  it('rejects a backup extension without a leading dot', () => {
    expect(() => defineProductIdentity({ ...base, backup: { ...base.backup, extension: 'wabak' } })).toThrow(/backup.extension/);
  });

  it('has no defaults: a missing field is a type error and a run-time error', () => {
    const { keyPrefix: _k, ...rest } = base;
    // @ts-expect-error keyPrefix is required.
    expect(() => defineProductIdentity(rest)).toThrow(/keyPrefix/);
  });

  it('returns a frozen copy', () => {
    const id = defineProductIdentity(base);
    expect(Object.isFrozen(id)).toBe(true);
    expect(Object.isFrozen(id.backup)).toBe(true);
  });
});

// Worked All 018 T010 (FR-010): two products in one account must not share a distinguishing value.
describe('identity clashes', () => {
  const other: ProductIdentity = {
    productId: 'example-game',
    displayName: 'Example',
    keyPrefix: 'EX',
    cryptoDomain: 'example-game',
    sessionCookie: '__Host-ex_session',
    ipHashFallbackSaltRoot: 'example-game',
    manifestDir: '.ex',
    backup: { extension: '.exbak', cryptoDomain: 'example/backup/v1', magic: 'EXBAK1' },
    webStoragePrefix: 'ex.',
  };

  it('the two real identities, and War Machines’ kit-layout magic, are clear of each other', () => {
    expect(identityClashes(WAR_MACHINES_IDENTITY, WORKED_ALL_IDENTITY)).toEqual([]);
    expect(() => assertNoIdentityClash(WAR_MACHINES_IDENTITY, WORKED_ALL_IDENTITY)).not.toThrow();
    // War Machines' backups pass WMBAK2 (017 D3); Worked All's pass WABAK1.
    expect('WMBAK2').not.toBe('WABAK1');
    expect(
      identityClashes(
        { ...WAR_MACHINES_IDENTITY, backup: { ...WAR_MACHINES_IDENTITY.backup, magic: 'WMBAK2' } },
        { ...WORKED_ALL_IDENTITY, backup: { ...WORKED_ALL_IDENTITY.backup, magic: 'WABAK1' } },
      ),
    ).toEqual([]);
  });

  it.each([
    ['productId', { productId: 'worked-all' }],
    ['keyPrefix', { keyPrefix: 'WA' }],
    ['cryptoDomain', { cryptoDomain: WORKED_ALL_IDENTITY.cryptoDomain }],
    ['sessionCookie', { sessionCookie: '__Host-wa_session' }],
    ['manifestDir', { manifestDir: '.wa' }],
  ])('names a shared %s', (field, change) => {
    const c = identityClashes({ ...other, ...change }, WORKED_ALL_IDENTITY);
    expect(c.map((x) => x.field)).toEqual([field]);
    expect(() => assertNoIdentityClash({ ...other, ...change }, WORKED_ALL_IDENTITY)).toThrow(`clash: ${field}=`);
  });

  it('names each shared backup value, and every shared value at once', () => {
    const b = { ...other, backup: { ...WORKED_ALL_IDENTITY.backup } };
    expect(identityClashes(b, WORKED_ALL_IDENTITY).map((x) => x.field)).toEqual(['backup.extension', 'backup.cryptoDomain', 'backup.magic']);
    expect(identityClashes(WORKED_ALL_IDENTITY, WORKED_ALL_IDENTITY)).toHaveLength(8);
  });

  it('similar values are not a clash (WM and WA)', () => {
    expect(identityClashes({ ...other, keyPrefix: 'WM' }, WORKED_ALL_IDENTITY)).toEqual([]);
  });
});
