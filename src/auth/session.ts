/** Session cookies: `__Host-<product>_session` (Secure; HttpOnly; SameSite=Lax; Path=/), 30-day absolute expiry. */
import type { ProductIdentity } from './identity.js';

export const SESSION_TTL_SECONDS = 30 * 86_400;
/** `last_seen_at` is written at most this often, to keep D1 writes low. */
export const SESSION_TOUCH_INTERVAL = 3600;

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function sessionCookie(identity: Pick<ProductIdentity, 'sessionCookie'>, token: string, maxAge: number): string {
  return `${identity.sessionCookie}=${token}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

export function clearSessionCookie(identity: Pick<ProductIdentity, 'sessionCookie'>): string {
  return `${identity.sessionCookie}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
}
