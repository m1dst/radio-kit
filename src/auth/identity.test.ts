/** `ProductIdentity` validation (001 T065; Worked All 004 T011). The kit has no defaults. */
import { describe, expect, it } from 'vitest';
import { defineProductIdentity, type ProductIdentity } from './identity.js';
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
