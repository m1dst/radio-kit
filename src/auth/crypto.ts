/**
 * Credential primitives (War Machines ADR-0004). Keys and codes: 130 bits from
 * `crypto.getRandomValues`, Crockford base32. Verifiers: SHA-256 with per-product domain separation,
 * which is safe for uniformly random high-entropy secrets and cheap enough for the 10 ms CPU budget.
 * Works in Workers and Node (WebCrypto).
 */
import { sha256Hex, toHex } from '../ham/hash.js';
import type { ProductIdentity } from './identity.js';
import { encodeCrockford, formatAccessKey, normalizeAccessKey } from './keys.js';

export interface CredentialCrypto {
  generateSecretRaw(): string;
  generateAccessKey(): { display: string; raw: string };
  accessKeyVerifier(input: string): Promise<string | null>;
  recoveryCodeVerifier(input: string): Promise<string | null>;
  generateSessionToken(): string;
  sessionTokenHash(token: string): Promise<string>;
  hashClientAddress(ip: string, salt: string): Promise<string>;
}

export function credentialCrypto(identity: Pick<ProductIdentity, 'keyPrefix' | 'cryptoDomain'>): CredentialCrypto {
  const KEY_DOMAIN = `${identity.cryptoDomain}/access-key/v1\u0000`;
  const RECOVERY_DOMAIN = `${identity.cryptoDomain}/recovery-code/v1\u0000`;
  const SESSION_DOMAIN = `${identity.cryptoDomain}/session/v1\u0000`;

  const generateSecretRaw = () => {
    const bytes = new Uint8Array(17); // 136 bits; 26 chars × 5 bits = 130 bits used
    crypto.getRandomValues(bytes);
    return encodeCrockford(bytes);
  };

  return {
    generateSecretRaw,
    generateAccessKey() {
      const raw = generateSecretRaw();
      return { raw, display: formatAccessKey(identity, raw) };
    },
    async accessKeyVerifier(input) {
      const raw = normalizeAccessKey(identity, input);
      return raw ? `sha256:${await sha256Hex(KEY_DOMAIN + raw)}` : null;
    },
    async recoveryCodeVerifier(input) {
      const raw = normalizeAccessKey(identity, input);
      return raw ? `sha256:${await sha256Hex(RECOVERY_DOMAIN + raw)}` : null;
    },
    generateSessionToken() {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return toHex(bytes);
    },
    sessionTokenHash: (token) => sha256Hex(SESSION_DOMAIN + token),
    async hashClientAddress(ip, salt) {
      return (await sha256Hex(`ip\u0000${salt}\u0000${ip}`)).slice(0, 32);
    },
  };
}
