/**
 * `@sdarc/radio-kit/testing`: helpers for consumers' tests. Not for production code.
 */

/** Builds ADIF text from records (field names are ADIF names, values strings). */
export function adif(records: ReadonlyArray<Record<string, string>>, header = 'radio-kit test log'): string {
  const enc = new TextEncoder();
  const field = (name: string, value: string) => `<${name}:${enc.encode(value).length}>${value}`;
  const body = records
    .map(
      (r) =>
        Object.entries(r)
          .map(([k, v]) => field(k, v))
          .join(' ') + ' <EOR>',
    )
    .join('\n');
  return `${header}\n<ADIF_VER:5>3.1.4 <EOH>\n${body}\n`;
}

/** A `fetch` stand-in returning canned responses in order (for updater tests). */
export function fakeFetch(
  responses: ReadonlyArray<{ status: number; body?: string; headers?: Record<string, string> } | Error>,
): typeof fetch & { calls: Request[] } {
  let i = 0;
  const calls: Request[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(new Request(input, init));
    const r = responses[Math.min(i++, responses.length - 1)];
    if (!r) throw new Error('fakeFetch: no responses configured');
    if (r instanceof Error) throw r;
    return new Response(r.body ?? null, { status: r.status, headers: r.headers ?? {} });
  }) as typeof fetch & { calls: Request[] };
  fn.calls = calls;
  return fn;
}
