"use client";

import { useEffect, useRef, useState } from "react";
import api from "../../lib/apiClient";
import { buttonClass, cardClass, crmApi, crmError, fieldClass, secondaryClass, type CountryDesk } from "../../lib/crm";

type Source = { _id: string; count: number };

type AgentOption = { id: string; name: string };
type Limits = { perAgent: number; total: number };
type Options = { sources: Source[]; agents: AgentOption[]; limits?: Limits; desk?: CountryDesk };
const fallbackLimits: Limits = { perAgent: 1000, total: 1000 };
export default function LeadDistribution({ version, onSave, desk }: { version: number; onSave: () => void; desk?: CountryDesk }) {
  const [options, setOptions] = useState<(Options & { version: number; reload: number }) | null>(null);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [source, setSource] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [quantity, setQuantity] = useState("100");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const submission = useRef<{ payload: string; key: string } | null>(null);
  const submitting = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    let retryDelay = 5000;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    setLoadError("");
    async function load() {
      try {
        const { data } = await api.get<Options>(crmApi + "/distributions/options", {
          params: { desk }, signal: controller.signal, timeout: 30_000,
        });
        if (controller.signal.aborted) return;
        if (data.desk !== desk) throw new Error("This desk’s assignment options are unavailable.");
        setOptions({ ...data, version, reload });
        setLoadError("");
      } catch (err) {
        if (controller.signal.aborted) return;
        const status = api.isAxiosError(err) ? err.response?.status : null;
        if (status === undefined || status === 408 || status === 429 || (status !== null && status >= 500)) {
          setLoadError("Could not load lead sources and agents. Retrying automatically.");
          retryTimer = setTimeout(load, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 30_000);
        } else {
          setLoadError(crmError(err, "Could not load lead sources and agents."));
        }
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(retryTimer); };
  }, [desk, version, reload]);
  const currentOptions = options?.desk === desk ? options : null;
  const loaded = currentOptions?.version === version && currentOptions.reload === reload;
  const { sources = [], agents: eligible = [], limits = fallbackLimits } = currentOptions ?? {};
  const available = sources.filter(item => !source || item._id === source).reduce((sum, item) => sum + item.count, 0);
  const seats = selected.filter(id => eligible.some(agent => agent.id === id));
  const count = Number(quantity);
  const maxQuantity = Math.min(limits.total, limits.perAgent * seats.length);
  const validQuantity = Number.isSafeInteger(count) && count >= 1 && count <= maxQuantity;
  const canSubmit = loaded && available > 0 && validQuantity && !busy;
  const planned = Math.min(count, available);
  async function assign() {
    if (submitting.current || !canSubmit) return;
    const payload = JSON.stringify({ desk, source, agents: seats, quantity: count });
    const key = submission.current?.payload === payload ? submission.current.key : crypto.randomUUID();
    submission.current = { payload, key };
    submitting.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data } = await api.post<{ assigned: number; counts: number[] }>(crmApi + "/distributions", {
        source, agents: seats, quantity: count, requestId: key, ...(desk && { desk }),
      });
      const details = seats.map((id, i) => (eligible.find(agent => agent.id === id)?.name || "Agent") + " " + data.counts[i]);
      setNotice(data.assigned + " of " + count + " assigned · " + details.join(", "));
      submission.current = null;
      onSave();
    } catch (err) { setError(crmError(err, "Distribution could not be confirmed. Retry the same selection.")); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <section id="bulk-assign" className={cardClass + " scroll-mt-20"} aria-labelledby="bulk-assign-title">
    <h2 id="bulk-assign-title" className="text-lg font-semibold">Bulk assign leads</h2>
    <form className="mt-3 grid gap-3" onSubmit={event => { event.preventDefault(); void assign(); }}>
      <label className="text-sm">Source
        <select className={fieldClass} value={source} disabled={busy || !loaded} onChange={e => setSource(e.target.value)}>
          <option value="">All available sources</option>
          {source && !sources.some(item => item._id === source) && <option value={source} disabled>{source} · unavailable</option>}
          {sources.filter(item => item._id).map(item => <option key={item._id} value={item._id}>{item._id} · {item.count}</option>)}
        </select>
      </label>
      <label className="text-sm">Total leads to assign
        <input className={fieldClass} type="number" required min={1} max={seats.length ? maxQuantity : limits.total}
          value={quantity} disabled={busy} onChange={e => setQuantity(e.target.value)}
          aria-describedby={seats.length ? "bulk-assignment-limit" : undefined} />
      </label>
      <fieldset disabled={busy || !loaded}><legend className="text-sm">Agents</legend>
        <div className="mt-2 flex flex-wrap gap-3">{eligible.map(agent => <label key={agent.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={seats.includes(agent.id)} onChange={e => setSelected(ids => e.target.checked ? [...ids, agent.id] : ids.filter(id => id !== agent.id))} />{agent.name}
        </label>)}</div>
      </fieldset>
      {!loaded && <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
        <p role="status">{loadError || "Loading lead sources and agents…"}</p>
        {loadError && <button type="button" className={secondaryClass} onClick={() => setReload(value => value + 1)}>Retry loading options</button>}
      </div>}
      {loaded && !eligible.length && <p className="text-sm text-slate-300">No eligible agents for this desk.</p>}
      {loaded && <p className="text-sm text-slate-300">{available} available{validQuantity && planned > 0 && " · " + seats.map((id, index) =>
        (eligible.find(agent => agent.id === id)?.name || "Agent") + " " + (Math.floor(planned / seats.length) + Number(index < planned % seats.length))).join(", ")}</p>}
      {seats.length > 0 && <p id="bulk-assignment-limit" className="text-sm text-slate-300">
        Up to {maxQuantity.toLocaleString("en")} leads for the selected agents.
      </p>}
      <button className={buttonClass} disabled={!canSubmit}>{busy ? "Assigning leads…" : "Assign leads"}</button>
    </form>
    {notice && <p role="status" className="mt-2 text-sm text-emerald-300">{notice}</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
  </section>;
}
