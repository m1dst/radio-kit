import { fail } from './errors.js';

export const DEFAULT_MAX_REQUEST_BYTES = 256 * 1024;

/** Reads a JSON body with a hard byte limit (declared and streamed). Requires `Content-Type: application/json`. */
export async function readJson<T = unknown>(request: Request, maxBytes = DEFAULT_MAX_REQUEST_BYTES): Promise<T> {
  const type = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json\b/i.test(type)) throw fail('UNSUPPORTED_MEDIA_TYPE', 'Requests must be sent as application/json');
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > maxBytes) throw fail('PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`, { maxBytes });
  const reader = request.body?.getReader();
  if (!reader) throw fail('VALIDATION_FAILED', 'Request body is required');
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw fail('PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`, { maxBytes });
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(buf)) as T;
  } catch {
    throw fail('VALIDATION_FAILED', 'Request body is not valid JSON');
  }
}

export function requireObject(v: unknown): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw fail('VALIDATION_FAILED', 'Request body must be a JSON object');
  return v as Record<string, unknown>;
}

export function requireString(o: Record<string, unknown>, key: string, max: number): string {
  const v = o[key];
  if (typeof v !== 'string' || v.length === 0 || v.length > max)
    throw fail('VALIDATION_FAILED', `Field "${key}" must be a string of 1–${max} characters`, { field: key });
  return v;
}

export function optionalString(o: Record<string, unknown>, key: string, max: number): string | undefined {
  const v = o[key];
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > max)
    throw fail('VALIDATION_FAILED', `Field "${key}" must be a string of at most ${max} characters`, { field: key });
  return v;
}
