/**
 * Optional "remember my access key on this device" (War Machines spec 004 FR-412a). Off unless the
 * person ticks it. The key sits in this browser's localStorage under `<webStoragePrefix>rememberedKey.v1`,
 * so anyone using this browser profile can sign in as them; the UI says so. The session cookie itself
 * never goes into browser storage. Every access survives unavailable storage.
 */
import { normalizeAccessKey } from '../auth/keys.js';
import type { ProductIdentity } from '../auth/identity.js';
import { normalizeCallsign } from '../ham/callsign.js';

export interface RememberedKey {
  callsign: string;
  accessKey: string;
}

export interface RememberedKeyStore {
  load(): RememberedKey | null;
  remember(callsign: string, accessKey: string): boolean;
  forget(): void;
  isRemembered(callsign?: string): boolean;
}

export function rememberedKey(identity: Pick<ProductIdentity, 'webStoragePrefix' | 'keyPrefix'>): RememberedKeyStore {
  const STORAGE_KEY = `${identity.webStoragePrefix}rememberedKey.v1`;
  const load = (): RememberedKey | null => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw) as Partial<RememberedKey>;
      if (typeof v.callsign !== 'string' || typeof v.accessKey !== 'string' || !normalizeAccessKey(identity, v.accessKey)) return null;
      return { callsign: v.callsign, accessKey: v.accessKey };
    } catch {
      return null;
    }
  };
  return {
    load,
    remember(callsign, accessKey) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ callsign: normalizeCallsign(callsign), accessKey }));
        return true;
      } catch {
        return false;
      }
    },
    forget() {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage unavailable: nothing is stored.
      }
    },
    isRemembered(callsign) {
      const k = load();
      return !!k && (callsign === undefined || k.callsign === normalizeCallsign(callsign));
    },
  };
}
