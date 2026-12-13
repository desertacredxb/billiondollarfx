"use client";

import { useRef, useState } from "react";
import { buttonClass, crmError, fieldClass, secondaryClass } from "../../lib/crm";

export default function MobileEditor({ existing, onSave }: {
  existing?: boolean;
  onSave: (phone: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  function close() {
    if (input.current) input.current.value = "";
    setEditing(false);
    setError("");
  }

  async function save() {
    if (saving || !input.current?.value.trim()) return;
    setSaving(true);
    setError("");
    try {
      await onSave(input.current.value.trim());
      close();
    } catch (reason) {
      setError(crmError(reason, "Could not save the mobile number."));
    } finally {
      setSaving(false);
    }
  }

  return editing ? <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void save(); }}>
    <label className="text-sm">
      Mobile with country code
      <input ref={input} type="tel" className={fieldClass + " mt-1 block"} autoFocus required autoComplete="off"
        placeholder="+Country code and number" maxLength={50} disabled={saving} />
    </label>
    <button type="submit" className={buttonClass} disabled={saving}>{saving ? "Saving…" : "Save mobile"}</button>
    <button type="button" className={secondaryClass} disabled={saving} onClick={close}>Cancel</button>
    {error && <p role="alert" className="w-full text-sm text-red-300">{error}</p>}
  </form> : <button type="button" className={secondaryClass} onClick={() => setEditing(true)}>{existing ? "Correct mobile" : "Add mobile"}</button>;
}
