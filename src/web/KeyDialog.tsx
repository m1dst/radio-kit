/**
 * One-time access-key reveal (from War Machines). The server never shows the key again: the person
 * must save it (copy, download, or let the browser's password manager keep it) and may choose to
 * remember it on this device. Focus moves into the dialog on open and back to the opener on close;
 * Escape cannot dismiss it before the person confirms. Unstyled: products style the class names.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { RememberedKeyStore } from './remembered-key.js';
import { RememberKeyCheckbox } from './RememberKey.js';

export interface KeyDialogProps {
  callsign: string;
  accessKey: string;
  onConfirm: () => void;
  store: RememberedKeyStore;
  /** Text file offered by "Download as text file". */
  download: { fileName: string; heading: string };
  title?: string;
  /** Offer the key to the browser's password manager (a username + new-password form submitted on Continue). */
  passwordManager?: boolean;
}

export function KeyDialog({ callsign, accessKey, onConfirm, store, download, title = 'Your access key', passwordManager = false }: KeyDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState(false);
  // Pre-ticked when this device already remembers this person's key, so a new key replaces it.
  const [remember, setRemember] = useState(() => store.isRemembered(callsign));

  useEffect(() => {
    opener.current = document.activeElement;
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === 'function') {
        try {
          d.showModal();
        } catch {
          d.setAttribute('open', '');
        }
      } else d.setAttribute('open', '');
    }
    firstRef.current?.focus();
  }, []);

  const saveText = () => {
    const text = `${download.heading}\n\nCallsign: ${callsign}\nAccess key: ${accessKey}\nSite: ${window.location.origin}\n\nKeep this safe. You need it to sign in on another device.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = download.fileName;
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  };

  const confirm = () => {
    if (remember) store.remember(callsign, accessKey);
    else if (store.isRemembered(callsign)) store.forget();
    ref.current?.close?.();
    ref.current?.removeAttribute('open');
    const back = opener.current;
    onConfirm();
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saved) confirm();
  };

  const body = (
    <>
      <h2 id={`${id}-title`} className="h3">
        {title}
      </h2>
      <p id={`${id}-desc`}>
        This is shown <strong>only once</strong>. Save it now: you need it with your callsign <strong>{callsign}</strong> to sign in on another device. The club
        cannot read it back; a lost key needs the organiser's help.
      </p>
      <p className="key" data-testid="access-key">
        {accessKey}
      </p>
      <div className="row">
        <button
          ref={firstRef}
          type="button"
          className="btn"
          onClick={() =>
            void navigator.clipboard?.writeText(accessKey).then(() => {
              setCopied(true);
              setSaved(true);
            })
          }
        >
          {copied ? 'Copied ✓' : 'Copy key'}
        </button>
        <button type="button" className="btn" onClick={saveText}>
          Download as text file
        </button>
      </div>
      {passwordManager && (
        <fieldset className="pm">
          <legend>Save it in your password manager</legend>
          <label htmlFor={`${id}-user`}>Callsign</label>
          <input id={`${id}-user`} name="username" autoComplete="username" readOnly value={callsign} />
          <label htmlFor={`${id}-key`}>Access key</label>
          <div className="row">
            <input id={`${id}-key`} name="password" type={reveal ? 'text' : 'password'} autoComplete="new-password" readOnly value={accessKey} />
            <button type="button" className="btn" aria-pressed={reveal} onClick={() => setReveal((r) => !r)}>
              {reveal ? 'Hide the key in this field' : 'Show the key in this field'}
            </button>
          </div>
        </fieldset>
      )}
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved my access key somewhere safe
      </label>
      <RememberKeyCheckbox id={`${id}-remember`} checked={remember} onChange={setRemember} />
      <button type={passwordManager ? 'submit' : 'button'} className="btn btn--primary" disabled={!saved} onClick={passwordManager ? undefined : confirm}>
        Continue
      </button>
    </>
  );

  return (
    <dialog ref={ref} className="dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-desc`} onCancel={(e) => e.preventDefault()}>
      {passwordManager ? (
        <form method="post" action="#" onSubmit={onSubmit}>
          {body}
        </form>
      ) : (
        body
      )}
    </dialog>
  );
}
