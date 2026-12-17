"use client";

import { useState } from "react";
import { Phone } from "lucide-react";
import { buttonClass, crmError, fieldClass, secondaryClass, type BrowserDial } from "../../lib/crm";

export default function DialPad({ browserDial, ready, hint }: { browserDial: BrowserDial; ready: boolean; hint: string }) {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function changePhone(value: string) {
    setPhone(value.slice(0, 40));
    setError("");
  }

  async function dial() {
    if (!ready || busy || !phone.trim()) return;
    setBusy(true);
    setError("");
    try {
      await browserDial({ phone: phone.trim() });
    } catch (error) { setError(crmError(error, "The call request could not be confirmed.")); }
    finally { setBusy(false); }
  }

  return <details className="mt-4 border-t border-slate-700 pt-3">
    <summary className="cursor-pointer font-semibold">Dial pad</summary>
    <form className="mt-4 max-w-xs space-y-3" onSubmit={event => { event.preventDefault(); void dial(); }}>
      <label className="block text-sm">Phone number
        <input type="tel" className={fieldClass + " mt-1"} value={phone} maxLength={40} required disabled={busy} onChange={event => changePhone(event.target.value)} />
      </label>
      <p className="text-sm text-slate-300">Enter 10 digits for an Indian mobile. Include the country code for other numbers.</p>
      <p className="text-sm text-slate-300">New leads are saved in My leads. Existing leads keep their assigned agent.</p>
      <div className="grid grid-cols-3 gap-2" aria-label="Phone keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "0", "Backspace"].map(key =>
          <button key={key} type="button" className={secondaryClass} disabled={busy} onClick={() => changePhone(key === "Backspace" ? phone.slice(0, -1) : phone + key)}>{key}</button>)}
      </div>
      <button type="submit" className={buttonClass + " inline-flex items-center gap-2"} disabled={!ready || busy || !phone.trim()}>
        <Phone size={16} /> {busy ? "Requesting call…" : "Call from CRM"}
      </button>
      {!ready && <p className="text-sm text-slate-300">{hint}</p>}
      {error && ready && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </form>
  </details>;
}
