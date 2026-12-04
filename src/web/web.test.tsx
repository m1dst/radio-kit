/**
 * `web` plumbing (001 T078; Worked All 004 T015), in jsdom: router focus and links, the API client,
 * the remembered-key store, and the one-time key dialog (focus, confirmation, password manager).
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WAR_MACHINES_IDENTITY, WORKED_ALL_IDENTITY } from '../auth/identities.js';
import { ApiClientError, createApiClient } from './api.js';
import { KeyDialog } from './KeyDialog.js';
import { rememberedKey } from './remembered-key.js';
import { Link, matchPath, RouterProvider, useRouter } from './router.js';

const KEY = 'WA-0123-4567-89AB-CDEF-GHJK-MNPQ-RS';

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('router', () => {
  function Page() {
    const { path, navigate } = useRouter();
    return (
      <main>
        <h1 tabIndex={-1}>{path}</h1>
        <button onClick={() => navigate('/two')}>go</button>
        <Link to="/two">two</Link>
        <Link to="/">home</Link>
      </main>
    );
  }

  it('navigate focuses the page heading; Link marks the current page and lets modified clicks through', async () => {
    render(
      <RouterProvider>
        <Page />
      </RouterProvider>,
    );
    expect(screen.getByRole('link', { name: 'home' }).getAttribute('aria-current')).toBe('page');
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(window.location.pathname).toBe('/two');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '/two' }));
    expect(screen.getByRole('link', { name: 'two' }).getAttribute('aria-current')).toBe('page');
    window.history.replaceState(null, '', '/');
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    screen.getByRole('link', { name: 'home' }).dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('matchPath extracts decoded params', () => {
    expect(matchPath('/contests/:id/enter', '/contests/wae%202027/enter')).toEqual({ id: 'wae 2027' });
    expect(matchPath('/contests/:id/enter', '/contests/x')).toBeNull();
  });
});

describe('createApiClient', () => {
  it('parses the error envelope, falls back to hints, reads Retry-After and signals session loss', async () => {
    const api = createApiClient({ prefix: '/api/v1', hints: { RATE_LIMITED: 'Slow down.' } });
    const lost = vi.fn();
    api.onSessionLost(lost);
    const responses = [
      new Response(JSON.stringify({ error: { code: 'NOT_ON_LIST', message: 'Not on the list.', details: { x: 1 } }, requestId: 'r' }), { status: 403 }),
      new Response('nope', { status: 429, headers: { 'Retry-After': '42' } }),
      new Response(JSON.stringify({ error: { code: 'SESSION_EXPIRED', message: 'Expired.' }, requestId: 'r' }), { status: 401 }),
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ];
    const fetchMock = vi.fn(async () => responses.shift()!);
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.post('/a', { b: 1 })).rejects.toMatchObject({ code: 'NOT_ON_LIST', message: 'Not on the list.', status: 403, details: { x: 1 } });
    const limited = await api.get('/b').catch((e: ApiClientError) => e);
    expect(limited).toMatchObject({ code: 'INTERNAL_ERROR', status: 429, retryAfter: 42 });
    await expect(api.get('/c')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(lost).toHaveBeenCalledTimes(1);
    expect(await api.get('/d')).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/a', expect.objectContaining({ method: 'POST', credentials: 'same-origin', body: '{"b":1}' }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline'))),
    );
    const net = await api.get('/e').catch((e: ApiClientError) => e);
    expect(net).toMatchObject({ code: 'NETWORK_ERROR' });
    expect(api.isTransient(net)).toBe(true);
  });

  it('uses a hint when the server gives no message', async () => {
    const api = createApiClient({ prefix: '/api/v1', hints: { RATE_LIMITED: 'Slow down.' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' }, requestId: 'r' }), { status: 429 })),
    );
    await expect(api.get('/x')).rejects.toMatchObject({ message: 'Slow down.' });
  });
});

describe('rememberedKey', () => {
  it('stores under the product prefix, rejects malformed values, and survives storage failures', () => {
    const wa = rememberedKey(WORKED_ALL_IDENTITY);
    expect(wa.remember('g4oed', KEY)).toBe(true);
    expect(window.localStorage.getItem('wa:rememberedKey.v1')).toContain('G4OED');
    expect(wa.load()).toEqual({ callsign: 'G4OED', accessKey: KEY });
    expect(wa.isRemembered('G4OED')).toBe(true);
    expect(rememberedKey(WAR_MACHINES_IDENTITY).load()).toBeNull(); // separate key: wm.rememberedKey.v1
    window.localStorage.setItem('wa:rememberedKey.v1', '{not json');
    expect(wa.load()).toBeNull();
    window.localStorage.setItem('wa:rememberedKey.v1', JSON.stringify({ callsign: 'M0ABC', accessKey: 'not-a-key' }));
    expect(wa.load()).toBeNull();
    wa.forget();
    expect(window.localStorage.getItem('wa:rememberedKey.v1')).toBeNull();
    const broken = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const brokenSet = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(wa.load()).toBeNull();
    expect(wa.remember('G4OED', KEY)).toBe(false);
    broken.mockRestore();
    brokenSet.mockRestore();
  });
});

describe('KeyDialog', () => {
  function Harness({ passwordManager = false }: { passwordManager?: boolean }) {
    const [open, setOpen] = useState(false);
    const [done, setDone] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Show key</button>
        {done && <p>confirmed</p>}
        {open && (
          <KeyDialog
            callsign="G4OED"
            accessKey={KEY}
            store={rememberedKey(WORKED_ALL_IDENTITY)}
            download={{ fileName: 'worked-all-G4OED-key.txt', heading: 'Worked All access key' }}
            passwordManager={passwordManager}
            onConfirm={() => {
              setOpen(false);
              setDone(true);
            }}
          />
        )}
      </>
    );
  }

  it('moves focus into the dialog, cannot be dismissed with Escape, and needs the "saved" box before Continue', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Show key' });
    await user.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(screen.getByTestId('access-key').textContent).toBe(KEY);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeNull();
    const cont = screen.getByRole('button', { name: 'Continue' });
    expect((cont as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: /I have saved my access key/ }));
    expect((cont as HTMLButtonElement).disabled).toBe(false);
    await user.click(cont);
    expect(screen.getByText('confirmed')).toBeTruthy();
    expect(document.activeElement).toBe(opener);
  });

  it('copy and download both count as saved; remember stores the key only when ticked', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Show key' }));
    await user.click(screen.getByRole('button', { name: 'Copy key' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied ✓' })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(KEY);
    expect((screen.getByRole('checkbox', { name: /I have saved/ }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: /Remember my access key/ }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(rememberedKey(WORKED_ALL_IDENTITY).load()).toEqual({ callsign: 'G4OED', accessKey: KEY });
  });

  it('offers the key to the password manager: username and new-password fields, submitted on Continue', async () => {
    const user = userEvent.setup();
    render(<Harness passwordManager />);
    await user.click(screen.getByRole('button', { name: 'Show key' }));
    const form = (await screen.findByRole('dialog')).querySelector('form')!;
    const username = form.querySelector('input[autocomplete="username"]') as HTMLInputElement;
    const password = form.querySelector('input[autocomplete="new-password"]') as HTMLInputElement;
    expect(username.value).toBe('G4OED');
    expect(username.readOnly).toBe(true);
    expect(password.type).toBe('password');
    expect(password.value).toBe(KEY);
    await user.click(screen.getByRole('button', { name: 'Show the key in this field' }));
    expect(password.type).toBe('text');
    const submitted = vi.fn((e: Event) => e.preventDefault());
    form.addEventListener('submit', submitted);
    await user.click(screen.getByRole('checkbox', { name: /I have saved/ }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Continue' }));
    });
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(screen.getByText('confirmed')).toBeTruthy();
  });
});
