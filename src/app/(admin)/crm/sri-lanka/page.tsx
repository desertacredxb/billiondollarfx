"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import api from "../../../../../lib/apiClient";
import { useAdminSession } from "../../../../../lib/adminSession";
import { buttonClass, cardClass, crmApi, crmError, fieldClass, secondaryClass, STATUS_LABELS, type LeadPage } from "../../../../../lib/crm";
import { importBatches, readCrmFile } from "../../../../../lib/crmImport";

type Desk = {
  agents: { id: string; name: string; inDesk: boolean; oldLeads: number }[];
  leads: LeadPage;
  available: number;
};

type ImportResult = {
  imported: number;
  moved: number;
  assigned: number;
  duplicates: number;
  otherDesk: number;
  rejected: { row: number; reason: string }[];
};

export default function SriLankaDeskPage() {
  const owner = useAdminSession()?.role === "owner";
  const [desk, setDesk] = useState<Desk | null>(null);
  const [agentId, setAgentId] = useState("");
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("file");
  const [recipient, setRecipient] = useState("bank");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const agent = desk?.agents.find(item => item.id === agentId);

  useEffect(() => {
    if (!owner) return;
    const request = new AbortController();
    api.get<Desk>(crmApi + "/sri-lanka", { params: { page, search }, signal: request.signal }).then(({ data }) => {
      if (request.signal.aborted) return;
      setDesk(data);
      setAgentId(current => data.agents.some(item => item.id === current) ? current : data.agents.find(item => item.inDesk)?.id || "");
    }).catch(reason => {
      if (!request.signal.aborted) setError(crmError(reason, "The Sri Lanka desk could not load."));
    });
    return () => request.abort();
  }, [owner, page, search, refresh]);

  async function moveAgent() {
    if (!agent) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.put<{ released: number }>(crmApi + "/sri-lanka/agents/" + agent.id);
      setNotice(agent.name + " is on the Sri Lanka desk. " + data.released.toLocaleString() + " previous lead assignments released.");
      setRefresh(value => value + 1);
    } catch (reason) {
      setError(crmError(reason, "The desk assignment could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    if (!file || (recipient !== "bank" && !desk?.agents.some(item => item.id === recipient && item.inDesk))) return;
    setBusy(true);
    setError("");
    setImported(null);
    setProgress(null);
    setNotice("");
    const totals: ImportResult = { imported: 0, moved: 0, assigned: 0, duplicates: 0, otherDesk: 0, rejected: [] };
    try {
      const { leads } = await readCrmFile(file);
      if (!leads.length) throw new Error("Choose an Excel or CSV lead list with a phone number column.");
      let processed = 0;
      setProgress({ processed, total: leads.length });
      for (const rows of importBatches(leads, { maxRows: 1000, maxBytes: 400_000 })) {
        const form = new FormData();
        form.set("agent", recipient);
        form.set("source", source);
        form.set("rows", JSON.stringify(rows.map(({ row, phone, name, email, note, doNotCall }) => ({ row, phone, name, email, note, doNotCall }))));
        const { data } = await api.post<ImportResult>(crmApi + "/sri-lanka/import", form);
        totals.imported += data.imported;
        totals.moved += data.moved ?? 0;
        totals.assigned += data.assigned;
        totals.duplicates += data.duplicates;
        totals.otherDesk += data.otherDesk;
        totals.rejected.push(...data.rejected);
        processed += rows.length;
        setProgress({ processed, total: leads.length });
        setImported({ ...totals });
      }
      if (recipient === "bank") {
        const { data } = await api.post<{ assigned: number }>(crmApi + "/sri-lanka/distribute");
        setNotice(data.assigned ? data.assigned.toLocaleString() + " leads queued for Sri Lanka agents." : "Import complete. Leads are ready in the Sri Lanka Data Bank.");
      }
      setPage(1);
    } catch (reason) {
      setError(crmError(reason, "The upload stopped. Retry the same file to continue."));
    } finally {
      setRefresh(value => value + 1);
      setBusy(false);
    }
  }

  if (!owner) return <p className="text-sm text-slate-300">Owner access is required to manage the Sri Lanka desk.</p>;

  return <div className="mx-auto max-w-[1250px] space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-semibold tracking-tight">Sri Lanka Data Bank</h1>
      <Link className={secondaryClass} href="/crm">Back to BDFX CRM</Link>
    </header>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
    {desk ? <>
      <section className={cardClass} aria-labelledby="desk-agent">
        <h2 id="desk-agent" className="text-lg font-semibold">Desk agent</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">Agent
            <select className={fieldClass + " mt-1"} value={agentId} disabled={busy} onChange={event => setAgentId(event.target.value)}>
              <option value="">Choose agent</option>
              {desk.agents.map(item => <option key={item.id} value={item.id}>{item.name}{item.inDesk ? " · Sri Lanka" : ""}</option>)}
            </select>
          </label>
          <button type="button" className={buttonClass} disabled={busy || !agent || (agent.inDesk && !agent.oldLeads)}
            onClick={() => void moveAgent()}>Assign to Sri Lanka desk</button>
        </div>
        {agent && <p className="mt-2 text-sm text-slate-300">{agent.oldLeads.toLocaleString()} previous lead assignments to release. Lead records and call history stay in CRM.</p>}
        <p className="mt-2 text-sm text-slate-300">Agents on this desk receive new work from the Sri Lanka Data Bank.</p>
      </section>
      <section className={cardClass} aria-labelledby="desk-import">
        <h2 id="desk-import" className="text-lg font-semibold">Import Sri Lanka leads</h2>
        <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void upload(); }}>
          <label className="text-sm">Lead source
            <select className={fieldClass + " mt-1"} value={source} disabled={busy} onChange={event => setSource(event.target.value)}>
              <option value="file">Excel / CSV</option><option value="whatsapp">WhatsApp marketing list</option>
            </select>
          </label>
          <label className="text-sm">Assign to
            <select className={fieldClass + " mt-1"} value={recipient} disabled={busy} onChange={event => setRecipient(event.target.value)}>
              <option value="bank">Sri Lanka Data Bank</option>
              {desk.agents.filter(item => item.inDesk).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="text-sm">Lead file
            <input type="file" accept=".xlsx,.csv" className={fieldClass + " mt-1"} disabled={busy}
              onChange={event => setFile(event.target.files?.[0] || null)} />
          </label>
          <button className={buttonClass} disabled={busy || !file}>{busy ? "Importing…" : "Import Sri Lanka leads"}</button>
        </form>
        {progress && <p role="status" className="mt-3 text-sm text-slate-300">{progress.processed.toLocaleString()} of {progress.total.toLocaleString()} rows processed</p>}
        {imported && <div role="status" className="mt-3 text-sm text-slate-300">
          <p>{imported.imported.toLocaleString()} added · {imported.moved.toLocaleString()} moved into Sri Lanka · {imported.assigned.toLocaleString()} assigned · {imported.duplicates.toLocaleString()} duplicates · {imported.otherDesk.toLocaleString()} already in the main desk · {imported.rejected.length} rows to review</p>
          {!!imported.rejected.length && <ul className="mt-2 space-y-1 text-amber-200">{imported.rejected.slice(0, 10).map(({ row, reason }, index) =>
            <li key={index}>Row {row} · {reason}</li>)}</ul>}
        </div>}
      </section>
      <section className={cardClass} aria-labelledby="desk-leads">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="desk-leads" className="text-lg font-semibold">Sri Lanka leads <span className="text-sm font-normal text-slate-300">{desk.leads.total.toLocaleString()} · {desk.available?.toLocaleString() ?? "—"} available</span></h2>
          <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
            <label className="text-sm">Search leads<input value={searchInput} onChange={event => setSearchInput(event.target.value)} className={fieldClass + " mt-1"} /></label>
            <button className={secondaryClass}>Search</button>
          </form>
        </div>
        {desk.leads.rows.length ? <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-300"><tr>{["Lead", "Phone", "Source", "Agent", "Status"].map(label => <th scope="col" key={label} className="p-2">{label}</th>)}</tr></thead>
            <tbody>{desk.leads.rows.map(lead => <tr key={lead.id} className="border-t border-slate-700">
              <td className="p-2">{lead.name || lead.leadId}</td><td className="p-2">{lead.phone}</td><td className="p-2">{lead.source}</td>
              <td className="p-2">{desk.agents.find(item => item.id === lead.assignedTo)?.name || "Unassigned"}</td>
              <td className="p-2">{STATUS_LABELS[lead.status] || lead.status}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="mt-3 text-sm text-slate-300">No Sri Lanka leads match this view.</p>}
        {(page > 1 || desk.leads.total > desk.leads.limit) && <nav className="mt-3 flex gap-2" aria-label="Sri Lanka lead pages">
          <button type="button" className={secondaryClass} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button type="button" className={secondaryClass} disabled={page * desk.leads.limit >= desk.leads.total} onClick={() => setPage(page + 1)}>Next</button>
        </nav>}
      </section>
    </> : !error && <p role="status" className="text-sm text-slate-300">Loading Sri Lanka desk…</p>}
  </div>;
}
