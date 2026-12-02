/** Opt-in "remember my access key on this device" checkbox with its warning. Unstyled: products style the class names. */
export function RememberKeyCheckbox({ checked, onChange, id }: { checked: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <div className="remember">
      <label className="check" htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${id}-hint`} /> Remember my access key
        on this device
      </label>
      <p id={`${id}-hint`} className="small muted">
        Anyone who uses this browser can then sign in as you. Only tick this on your own device; signing out forgets the key.
      </p>
    </div>
  );
}
