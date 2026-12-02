/** Typed client for a product's JSON API: structured errors, transient-failure detection and session-expiry signalling. */
import type { ApiErrorBody } from '../http/errors.js';

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface ApiClient {
  request<T>(method: 'GET' | 'POST', path: string, body?: unknown, opts?: { signal?: AbortSignal }): Promise<T>;
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  /** Called whenever a response says the session expired; returns an unsubscribe function. */
  onSessionLost(l: () => void): () => void;
  isTransient(e: unknown): boolean;
  errorText(e: unknown): string;
}

export function createApiClient(opts: { prefix: string; hints?: Partial<Record<string, string>> }): ApiClient {
  const listeners = new Set<() => void>();
  const hints = opts.hints ?? {};

  async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, o: { signal?: AbortSignal } = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${opts.prefix}${path}`, {
        method,
        credentials: 'same-origin',
        headers: body !== undefined || method === 'POST' ? { 'Content-Type': 'application/json' } : {},
        ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
        ...(o.signal ? { signal: o.signal } : {}),
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new ApiClientError('NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.', 0);
    }
    if (res.ok) return (await res.json()) as T;
    let parsed: Partial<ApiErrorBody> | null = null;
    try {
      parsed = (await res.json()) as ApiErrorBody;
    } catch {
      /* non-JSON error */
    }
    const code = parsed?.error?.code ?? 'INTERNAL_ERROR';
    if (code === 'SESSION_EXPIRED') listeners.forEach((l) => l());
    const retryAfter = Number(res.headers.get('Retry-After') ?? '') || undefined;
    throw new ApiClientError(code, parsed?.error?.message ?? hints[code] ?? `Request failed (${res.status})`, res.status, parsed?.error?.details, retryAfter);
  }

  return {
    request,
    get: (path, signal) => request('GET', path, undefined, signal ? { signal } : {}),
    post: (path, body) => request('POST', path, body),
    onSessionLost(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isTransient: (e) => e instanceof ApiClientError && (e.code === 'NETWORK_ERROR' || e.status === 429 || e.status >= 500),
    errorText: (e) => (e instanceof Error ? e.message : 'Unexpected error'),
  };
}
