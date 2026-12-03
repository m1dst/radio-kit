/** Account, database, secret and deploy operations through Wrangler (Worked All 009 T014), with fake runners. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CloudflareLimitError,
  d1Info,
  deployWorker,
  ensureD1,
  findD1,
  parseWorkersDevUrl,
  pendingMigrations,
  putSecret,
  secretNames,
  timeTravelBookmark,
  whoami,
  type WranglerRunner,
  type WranglerRunOptions,
} from './index.js';

interface Call {
  args: string[];
  opts?: WranglerRunOptions;
}

function fake(answer: (args: string[], opts?: WranglerRunOptions) => { code?: number; stdout?: string; stderr?: string }): {
  run: WranglerRunner;
  calls: Call[];
} {
  const calls: Call[] = [];
  const run: WranglerRunner = async (args, opts) => {
    calls.push({ args, ...(opts ? { opts } : {}) });
    const a = answer(args, opts);
    return { code: a.code ?? 0, stdout: a.stdout ?? '', stderr: a.stderr ?? '' };
  };
  return { run, calls };
}

describe('whoami', () => {
  it('parses the accounts', async () => {
    const { run } = fake(() => ({ stdout: 'warning\n{"loggedIn":true,"email":"o@example.invalid","accounts":[{"id":"a1","name":"Club"}]}' }));
    expect(await whoami(run)).toEqual({ loggedIn: true, email: 'o@example.invalid', accounts: [{ id: 'a1', name: 'Club' }] });
  });
  it("reports not signed in with Wrangler's message, never a token", async () => {
    const { run } = fake(() => ({ code: 1, stderr: 'You are not authenticated. Please run `wrangler login`.' }));
    const r = await whoami(run, { CLOUDFLARE_API_TOKEN: 'secret-token-value' });
    expect(r.loggedIn).toBe(false);
    expect(r.error).toMatch(/not authenticated/);
    expect(JSON.stringify(r)).not.toContain('secret-token-value');
  });
});

describe('D1', () => {
  it('ensureD1 creates only when missing', async () => {
    let exists = false;
    const { run, calls } = fake((args) => {
      if (args[1] === 'list') return { stdout: JSON.stringify(exists ? [{ uuid: 'u1', name: 'club-db' }] : [{ uuid: 'u0', name: 'other-db' }]) };
      if (args[1] === 'create') exists = true;
      return {};
    });
    expect(await ensureD1('club-db', run)).toEqual({ db: { uuid: 'u1', name: 'club-db' }, created: true });
    expect(calls.filter((c) => c.args[1] === 'create')).toHaveLength(1);
    expect(await ensureD1('club-db', run)).toEqual({ db: { uuid: 'u1', name: 'club-db' }, created: false });
    expect(calls.filter((c) => c.args[1] === 'create')).toHaveLength(1);
    expect(await findD1('nothing', run)).toBeNull();
  });

  it('passes env to every call', async () => {
    const { run, calls } = fake(() => ({ stdout: '[]' }));
    await findD1('x', run, { CLOUDFLARE_ACCOUNT_ID: 'acc' });
    expect(calls[0]!.opts?.env).toEqual({ CLOUDFLARE_ACCOUNT_ID: 'acc' });
  });

  it('pendingMigrations reads the remote list', async () => {
    const none = fake(() => ({ stdout: '✅ No migrations to apply!' }));
    expect(await pendingMigrations('club-db', 'wrangler.jsonc', none.run)).toEqual([]);
    expect(none.calls[0]!.args).toEqual(['d1', 'migrations', 'list', 'club-db', '--remote', '-c', 'wrangler.jsonc']);
    const some = fake(() => ({ stdout: 'Migrations to be applied:\n│ 0007_new.sql │\n│ 0008_more.sql │' }));
    expect(await pendingMigrations('club-db', 'wrangler.jsonc', some.run)).toEqual(['0007_new.sql', '0008_more.sql']);
    const failed = fake(() => ({ code: 1, stderr: 'boom' }));
    await expect(pendingMigrations('club-db', 'wrangler.jsonc', failed.run)).rejects.toThrow(/boom/);
  });

  it('d1Info reads the size', async () => {
    const { run } = fake(() => ({ stdout: '{"uuid":"u1","name":"club-db","database_size":123456}' }));
    expect(await d1Info('club-db', run)).toEqual({ sizeBytes: 123456 });
  });
});

describe('secrets', () => {
  it('secretNames is null when the Worker does not exist', async () => {
    expect(await secretNames('wrangler.jsonc', fake(() => ({ code: 1, stderr: 'This Worker does not exist' })).run)).toBeNull();
    expect(await secretNames('wrangler.jsonc', fake(() => ({ stdout: '[{"name":"IP_HASH_SALT","type":"secret_text"}]' })).run)).toEqual(['IP_HASH_SALT']);
  });

  it('putSecret sends the value on stdin, never in the arguments', async () => {
    const { run, calls } = fake(() => ({}));
    await putSecret('wrangler.jsonc', 'TURNSTILE_SECRET_KEY', 'the-secret-value', run);
    expect(calls[0]!.args).toEqual(['secret', 'put', 'TURNSTILE_SECRET_KEY', '-c', 'wrangler.jsonc']);
    expect(calls[0]!.args.join(' ')).not.toContain('the-secret-value');
    expect(calls[0]!.opts?.stdin).toBe('the-secret-value');
  });

  it('putSecret failures never echo the value', async () => {
    const { run } = fake(() => ({ code: 1, stderr: 'failed to upload' }));
    const e = (await putSecret('wrangler.jsonc', 'X', 'the-secret-value', run).catch((x: unknown) => x)) as Error;
    expect(e.message).toMatch(/failed to upload/);
    expect(e.message).not.toContain('the-secret-value');
  });
});

describe('deployWorker', () => {
  it('passes secrets through a 0600 file that is deleted afterwards, and returns the address', async () => {
    let seen: { path: string; text: string; mode: number } | null = null;
    const { run, calls } = fake((args) => {
      const path = args[args.indexOf('--secrets-file') + 1]!;
      seen = { path, text: readFileSync(path, 'utf8'), mode: statSync(path).mode & 0o777 };
      return { stdout: 'Uploaded club\nDeployed club triggers\n  https://club.someone.workers.dev\nCurrent Version ID: v1' };
    });
    const r = await deployWorker({ config: 'wrangler.jsonc', secrets: { IP_HASH_SALT: 'abc' }, message: 'v1', run });
    expect(r.url).toBe('https://club.someone.workers.dev');
    expect(JSON.parse(seen!.text)).toEqual({ IP_HASH_SALT: 'abc' });
    if (process.platform !== 'win32') expect(seen!.mode).toBe(0o600);
    expect(existsSync(seen!.path)).toBe(false);
    expect(calls[0]!.args.slice(0, 3)).toEqual(['deploy', '-c', 'wrangler.jsonc']);
    expect(calls[0]!.args).toContain('--message');
  });

  it('deletes the secrets file when the deploy fails, without echoing values', async () => {
    let path = '';
    const { run } = fake((args) => {
      path = args[args.indexOf('--secrets-file') + 1]!;
      return { code: 1, stderr: 'Upload failed' };
    });
    const e = (await deployWorker({ config: 'c', secrets: { IP_HASH_SALT: 'abc123secret' }, run }).catch((x: unknown) => x)) as Error;
    expect(e.message).toMatch(/Upload failed/);
    expect(e.message).not.toContain('abc123secret');
    expect(existsSync(path)).toBe(false);
  });

  it('passes no secrets file when there are none', async () => {
    const { run, calls } = fake(() => ({ stdout: 'https://club.x.workers.dev' }));
    await deployWorker({ config: 'c', run });
    expect(calls[0]!.args).not.toContain('--secrets-file');
  });

  it('turns the missing workers.dev subdomain into a plain instruction', async () => {
    const { run } = fake(() => ({ code: 1, stderr: 'You need to register a workers.dev subdomain before publishing to workers.dev' }));
    await expect(deployWorker({ config: 'c', run })).rejects.toThrow(/Workers & Pages once to choose one/);
  });

  it("turns Cloudflare's Worker limit into a typed error naming the limit", async () => {
    const { run } = fake(() => ({
      code: 1,
      stderr: 'X [ERROR] A request to the Cloudflare API failed. You have exceeded the limit of 100 Workers on your account. [code: 10037]',
    }));
    const e = (await deployWorker({ config: 'c', run }).catch((x: unknown) => x)) as Error;
    expect(e).toBeInstanceOf(CloudflareLimitError);
    expect((e as CloudflareLimitError).limit).toBe('workers');
    expect(e.message).toMatch(/Workers per account/);
  });

  it('parseWorkersDevUrl finds the first address', () => {
    expect(parseWorkersDevUrl('x https://a-b.c.workers.dev y')).toBe('https://a-b.c.workers.dev');
    expect(parseWorkersDevUrl('none')).toBeNull();
  });
});

describe('timeTravelBookmark', () => {
  it('returns the bookmark, or null when the info call fails', async () => {
    const ok = fake(() => ({ stdout: '{"bookmark":"00000085-0000024c-00004c6d-8e61117bf38d7adb71b934ebbf891683","timestamp":"2026-12-03T08:00:00Z"}' }));
    expect(await timeTravelBookmark('club-db', 'wrangler.jsonc', ok.run)).toBe('00000085-0000024c-00004c6d-8e61117bf38d7adb71b934ebbf891683');
    expect(ok.calls[0]!.args).toEqual(['d1', 'time-travel', 'info', 'club-db', '--json', '-c', 'wrangler.jsonc']);
    expect(await timeTravelBookmark('club-db', 'wrangler.jsonc', fake(() => ({ code: 1, stderr: 'nope' })).run)).toBeNull();
  });
});
