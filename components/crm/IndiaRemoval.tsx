"use client";

import { useEffect, useRef, useState } from "react";
import api from "../../lib/apiClient";
import { buttonClass, cardClass, crmApi, crmError, fieldClass, secondaryClass } from "../../lib/crm";

const number = new Intl.NumberFormat("en-IN");
type Summary = { total: number; leads: number; kept: number; assigned: number; callbacks: number; removed: number };
type Page = { moved: number; next: string | null };
const work = {
  REMOVE: { path: "/india-removal", doing: "Removing", done: "removed" },
  RESTORE: { path: "/india-removal/restore", doing: "Restoring", done: "restored" },
};

export default function IndiaRemoval() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function start(task: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      await task(controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      setMessage("");
      setError(crmError(reason, "This stopped before it finished. Check the numbers and start again; finished leads are not repeated."));
      // The old numbers are out of date once anything has moved.
      setSummary(null);
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  async function check(signal: AbortSignal) {
    setSummary((await api.get<Summary>(crmApi + "/india-removal", { signal, timeout: 60_000 })).data);
  }

  const count = () => start(async signal => { setMessage(""); await check(signal); });

  const move = (confirm: keyof typeof work, total: number) => start(async signal => {
    setTyped("");
    let moved = 0;
    let after: string | undefined;
    do {
      setMessage(work[confirm].doing + "… " + number.format(moved) + " of " + number.format(total) + ". Keep this page open.");
      const { data }: { data: Page } = await api.post<Page>(crmApi + work[confirm].path, { confirm, ...(after && { after }) }, { signal, timeout: 60_000 });
      moved += data.moved;
      after = data.next ?? undefined;
    } while (after);
    setMessage(number.format(moved) + " leads " + work[confirm].done + ".");
    await check(signal);
  });

  return <section className={cardClass}>
    <h2 className="text-lg font-semibold">Remove India leads from this CRM</h2>
    <p className="my-3 text-sm">Takes off only the leads already sent to Mondus on 23 December 2026. Leads marked Do not call back, registered clients, opened accounts, malformed numbers, and anything added or worked after the copy stay here. Removed leads are kept in a hidden safe copy, so call reports and call pay do not change and the leads can be put back.</p>
    <button type="button" className={secondaryClass} disabled={busy} onClick={count}>{busy ? "Working…" : "Check the numbers"}</button>
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    {error && <p role="alert" className="mt-3 text-amber-200">{error}</p>}
    {summary && <>
      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        {([["India leads here now", summary.total], ["Will be removed", summary.leads], ["Will stay", summary.kept],
          ["Of those removed, with an agent now", summary.assigned], ["Of those removed, with a callback still to come", summary.callbacks],
          ["Already removed", summary.removed]] as const).map(([label, value]) =>
          <div key={label} className="flex justify-between gap-4"><dt>{label}</dt><dd className="font-semibold">{number.format(value)}</dd></div>)}
      </dl>
      {(summary.leads > 0 || summary.removed > 0) && <label className="mt-4 block text-sm">
        Type REMOVE to take the leads off, or RESTORE to put removed leads back
        <input className={fieldClass + " mt-1"} value={typed} disabled={busy} autoComplete="off" onChange={event => setTyped(event.target.value)} />
      </label>}
      <div className="mt-3 flex flex-wrap gap-3">
        {summary.leads > 0 && <button type="button" className={buttonClass} disabled={busy || typed !== "REMOVE"} onClick={() => move("REMOVE", summary.leads)}>Remove {number.format(summary.leads)} leads</button>}
        {summary.removed > 0 && <button type="button" className={secondaryClass} disabled={busy || typed !== "RESTORE"} onClick={() => move("RESTORE", summary.removed)}>Put {number.format(summary.removed)} leads back</button>}
      </div>
    </>}
  </section>;
}
