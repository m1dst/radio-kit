/** Cloudflare Turnstile verification, only when the installation configures a secret. */
import { fail } from '../http/errors.js';

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstile(opts: {
  secret: string | undefined;
  token: string | undefined;
  remoteIp: string;
  fetch?: typeof fetch;
}): Promise<void> {
  if (!opts.secret) return;
  if (!opts.token) throw fail('TURNSTILE_FAILED', 'Please complete the human verification check.');
  const form = new FormData();
  form.append('secret', opts.secret);
  form.append('response', opts.token);
  form.append('remoteip', opts.remoteIp);
  let ok: boolean;
  try {
    const res = await (opts.fetch ?? fetch)(TURNSTILE_VERIFY_URL, { method: 'POST', body: form });
    ok = res.ok && ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    ok = false;
  }
  if (!ok) throw fail('TURNSTILE_FAILED', 'Human verification failed. Please try again.');
}
