/**
 * Stable API error codes (moved from War Machines `packages/shared/src/errors.ts`). Never rename a
 * code; add new ones. Products add their own with `defineErrorCodes`, which cannot redefine these.
 */
export const KIT_ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  SESSION_EXPIRED: 401,
  INVALID_CREDENTIALS: 401,
  RECOVERY_INVALID: 401,
  FORBIDDEN: 403,
  CSRF_REJECTED: 403,
  REGISTRATION_CLOSED: 403,
  NOT_ALLOWLISTED: 403,
  ACCOUNT_SUSPENDED: 403,
  TURNSTILE_FAILED: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CALLSIGN_TAKEN: 409,
  IMPORT_CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  QUOTA_EXCEEDED: 503,
} as const;

export type KitErrorCode = keyof typeof KIT_ERROR_STATUS;

export interface ApiErrorBody<C extends string = string> {
  error: { code: C; message: string; details?: Record<string, unknown> };
  requestId: string;
}

/** User-facing fallbacks for clients when the server message is unavailable. */
export const ERROR_HINTS: Partial<Record<string, string>> = {
  SESSION_EXPIRED: 'Your session has expired. Please sign in again with your callsign and access key.',
  UNAUTHENTICATED: 'Please sign in with your callsign and access key.',
  RATE_LIMITED: 'Too many attempts. Please wait a few minutes and try again.',
  QUOTA_EXCEEDED: "The club's free Cloudflare allowance for today has been used up. Please try again after 00:00 UTC.",
  PAYLOAD_TOO_LARGE: 'That request was too large.',
  REGISTRATION_CLOSED: 'Registration is closed. Please contact your club organiser.',
  NOT_ALLOWLISTED: 'This callsign is not on the club list. Please contact your club organiser.',
};

/** Structured API error. Messages must never contain secrets. */
export class HttpError extends Error {
  readonly status: number;
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly headers?: Record<string, string>,
    status?: number,
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status ?? (KIT_ERROR_STATUS as Record<string, number>)[code] ?? 500;
  }
}

/** Shorthand for a kit error. */
export function fail(code: KitErrorCode, message: string, details?: Record<string, unknown>, headers?: Record<string, string>): HttpError {
  return new HttpError(code, message, details, headers);
}

type NoKitCodes<P> = { [K in keyof P]: K extends KitErrorCode ? never : number };

/** Merges a product's codes with the kit's. A product code that redefines a kit code is a type error. */
export function defineErrorCodes<P extends Record<string, number>>(product: P & NoKitCodes<P>) {
  for (const k of Object.keys(product)) if (Object.hasOwn(KIT_ERROR_STATUS, k)) throw new Error(`Error code ${k} is a kit code`);
  const status = { ...KIT_ERROR_STATUS, ...product } as Record<KitErrorCode | keyof P, number>;
  return {
    status,
    fail(code: KitErrorCode | (keyof P & string), message: string, details?: Record<string, unknown>, headers?: Record<string, string>): HttpError {
      return new HttpError(code, message, details, headers, status[code]);
    },
  };
}

/** Maps D1/platform failures caused by exhausted free-tier quotas to QUOTA_EXCEEDED. */
export function classifyPlatformError(err: unknown): HttpError | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (/exceeded|quota|limit.*(reached|exceeded)|too many requests|D1_ERROR.*(overloaded|rate)/i.test(msg)) {
    return fail('QUOTA_EXCEEDED', "The club's free daily database allowance appears to be used up. Please try again after 00:00 UTC.");
  }
  return null;
}
