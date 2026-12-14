"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import api from "../../lib/apiClient";
import { useAdminSession } from "../../lib/adminSession";
import { useDubaiCallingDate } from "../../lib/useDubaiCallingDate";
import { buttonClass, cardClass, countryDesks, crmApi, crmError, fieldClass, secondaryClass, STATUS_LABELS,
  type CountryDesk, type LeadPage, type Overview } from "../../lib/crm";
import { importBatches, readCrmFile } from "../../lib/crmImport";
import { CallingProgress, CallingRefreshStatus, TeamCallingReport } from "./CallingProgress";
import CallingPeriod from "./CallingPeriod";
import { CrmDeskNav, TeamDataBanks } from "./CrmDesks";
import LeadDistribution from "./LeadDistribution";
import SalesTargets from "./SalesTargets";
import TeamLeadAssignments from "./TeamLeadAssignments";
import MobileEditor from "./MobileEditor";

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

export default function CountryCrmDesk({ country }: { country: CountryDesk }) {
  const session = useAdminSession();
  const owner = session?.role === "owner";
  const { name, slug } = countryDesks[country];
  const sriLanka = country === "sri_lanka";
  const canReport = owner || (sriLanka && session?.permissions.includes("crm_sri_lanka_reports"));
  const canAssign = sriLanka && (owner || session?.permissions.includes("crm_sri_lanka_assign"));
  const canManageData = owner || (sriLanka && session?.permissions.includes("crm_sri_lanka_lead_data"));
  const deskApi = crmApi + "/" + slug;
  const [loadedDesk, setDesk] = useState<(Desk & { country: CountryDesk }) | null>(null);
  const desk = loadedDesk?.country === country ? loadedDesk : null;
  const [overview, setOverview] = useState<Overview | null>(null);
  const { day, setDay, today } = useDubaiCallingDate();
  const [checkedAt, setCheckedAt] = useState("");
  const [overviewError, setOverviewError] = useState("");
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
  const [deskError, setDeskError] = useState("");
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const agent = desk?.agents.find(item => item.id === agentId);
  const calling = overview?.desk === country && overview.day === day ? overview : null;
  const agents = calling?.agents.filter(item => item.callTarget !== null) || [];
  const refreshDesk = () => setRefresh(value => value + 1);

  useEffect(() => {
    if (!canReport) return;
    const controller = new AbortController();
    let reading = false;
    async function load() {
      if (document.hidden || reading || controller.signal.aborted) return;
      reading = true;
      try {
        const { data } = await api.get<Overview>(crmApi + "/overview", { params: { day, desk: country }, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (data.desk !== country) throw new Error(name + " calling totals are unavailable.");
        setOverview(data);
        setOverviewError("");
        setCheckedAt(new Date().toISOString());
      } catch (reason) {
        if (!controller.signal.aborted) setOverviewError(crmError(reason, "Could not refresh the " + name + " calling totals."));
      } finally { reading = false; }
    }
    void load();
    const timer = day === today ? window.setInterval(load, 15_000) : undefined;
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [canReport, session?.email, country, day, today, name, refresh]);

  useEffect(() => {
    if (!canManageData) return;
    const request = new AbortController();
    setDeskError("");
    api.get<Desk>(deskApi, { params: { page, search }, signal: request.signal, timeout: 30_000 }).then(({ data }) => {
      if (request.signal.aborted) return;
      setDesk({ ...data, country });
      setAgentId(current => data.agents.some(item => item.id === current) ? current : data.agents.find(item => item.inDesk)?.id || "");
    }).catch(reason => {
      if (!request.signal.aborted) setDeskError(crmError(reason, "The " + name + " Data Bank could not load."));
    });
    return () => request.abort();
  }, [canManageData, session?.email, country, deskApi, name, page, search, refresh]);

  async function moveAgent() {
    if (!agent) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.put<{ released: number }>(deskApi + "/agents/" + agent.id);
      setNotice(agent.name + " is on the " + name + " desk. " + data.released.toLocaleString() + " previous lead assignments released.");
      refreshDesk();
    } catch (reason) {
      setError(crmError(reason, "The desk assignment could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    const target = owner ? recipient : "bank";
    if (!file || (target !== "bank" && !desk?.agents.some(item => item.id === target && item.inDesk))) return;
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
        form.set("agent", target);
        form.set("source", source);
        form.set("rows", JSON.stringify(rows.map(({ row, phone, name, email, note, doNotCall }) => ({ row, phone, name, email, note, doNotCall }))));
        const { data } = await api.post<ImportResult>(deskApi + "/import", form);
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
      if (target === "bank" && owner) {
        const assigned = await distributeAvailableLeads();
        if (!assigned) setNotice("Import complete. Leads are ready in the " + name + " Data Bank.");
      } else if (target === "bank") {
        setNotice("Import complete. Leads are ready in the " + name + " Data Bank.");
      }
      setPage(1);
    } catch (reason) {
      setError(crmError(reason, "The upload stopped. Retry the same file to continue."));
    } finally {
      refreshDesk();
      setBusy(false);
    }
  }

  async function distributeAvailableLeads() {
    const { data } = await api.post<{ assigned: number; busy?: boolean }>(deskApi + "/distribute");
    setNotice(data.busy ? "Automatic assignment is running." : data.assigned ? data.assigned.toLocaleString() + " leads queued for " + name + " agents." : "No leads were assigned. Check the available leads and agent queues.");
    return data.assigned;
  }

  async function distribute() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await distributeAvailableLeads();
      refreshDesk();
    } catch (reason) {
      setError(crmError(reason, "Lead distribution could not run."));
    } finally {
      setBusy(false);
    }
  }

  if (!canReport && !canAssign && !canManageData) return <p className="text-sm text-slate-300">Access to the {name} desk is required.</p>;

  return <div className="mx-auto max-w-[1450px] space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-semibold tracking-tight">CRM {name}</h1>
      {canReport && <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs text-slate-300">Report date · Dubai
          <input type="date" className={fieldClass + " mt-1"} value={day} onChange={event => setDay(event.target.value)} />
        </label>
        <button type="button" onClick={refreshDesk} aria-label="Refresh CRM report" className={secondaryClass}><RefreshCw size={18} /></button>
      </div>}
    </header>
    <CrmDeskNav current={country} session={session} />
    {canReport && <>
      {calling ? <>
        <CallingProgress agents={agents} activityAgents={calling.agents} target={calling.target} desk={country} team />
        <CallingRefreshStatus day={day} checkedAt={checkedAt} delayed={!!overviewError} />
        <TeamCallingReport agents={agents} target={calling.target} desk={country} onSave={refreshDesk} />
      </> : !overviewError && <p role="status" className="text-sm text-slate-300">Loading {name} calling progress…</p>}
      {overviewError && <p role="status" className="text-sm text-amber-200">{overviewError}</p>}
      <CallingPeriod day={day} today={today} version={refresh} desk={country} team />
      <SalesTargets day={day} version={refresh} desk={country} team />
    </>}
    {canAssign && <>
      <LeadDistribution version={refresh} desk={country} onSave={refreshDesk} />
      <TeamLeadAssignments initialSearch="" version={refresh} desk={country} maskedPhoneSearch={!owner} onSaved={refreshDesk} />
    </>}
    {canManageData && <>
    {owner && <section id="team-data" className={cardClass + " scroll-mt-20"} aria-labelledby="desk-team-data">
      <h2 id="desk-team-data" className="text-lg font-semibold">Team Data Bank</h2>
      <TeamDataBanks version={refresh} />
    </section>}
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {deskError && <p role="alert" className="text-sm text-amber-200">{deskError} <button type="button" className="underline" onClick={refreshDesk}>Retry loading Data Bank</button></p>}
    {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
    {desk ? <>
      {owner && <section className={cardClass} aria-labelledby="desk-agent">
        <h2 id="desk-agent" className="text-lg font-semibold">Desk agent</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">Agent
            <select className={fieldClass + " mt-1"} value={agentId} disabled={busy} onChange={event => setAgentId(event.target.value)}>
              <option value="">Choose agent</option>
              {desk.agents.map(item => <option key={item.id} value={item.id}>{item.name}{item.inDesk ? " · " + name : ""}</option>)}
            </select>
          </label>
          <button type="button" className={buttonClass} disabled={busy || !agent || (agent.inDesk && !agent.oldLeads)}
            onClick={() => void moveAgent()}>Assign to {name} desk</button>
        </div>
        {agent && <p className="mt-2 text-sm text-slate-300">{agent.oldLeads.toLocaleString()} previous lead assignments to release. Lead records and call history stay in CRM.</p>}
        <p className="mt-2 text-sm text-slate-300">Agents on this desk receive new work from the {name} Data Bank.</p>
      </section>}
      {owner && !sriLanka && <LeadDistribution version={refresh} desk={country} onSave={refreshDesk} />}
      <section id="crm-import" className={cardClass + " scroll-mt-20"} aria-labelledby="desk-import">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="desk-import" className="text-lg font-semibold">Import {name} leads</h2>
          <button type="button" className={secondaryClass} disabled={busy || !desk.available} onClick={() => void distribute()}>Distribute available leads</button>
        </div>
        <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void upload(); }}>
          <label className="text-sm">Lead source
            <select className={fieldClass + " mt-1"} value={source} disabled={busy} onChange={event => setSource(event.target.value)}>
              <option value="file">Excel / CSV</option><option value="whatsapp">WhatsApp marketing list</option>
            </select>
          </label>
          {owner && <label className="text-sm">Assign to
            <select className={fieldClass + " mt-1"} value={recipient} disabled={busy} onChange={event => setRecipient(event.target.value)}>
              <option value="bank">{name} Data Bank</option>
              {desk.agents.filter(item => item.inDesk).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
          <label className="text-sm">Lead file
            <input type="file" accept=".xlsx,.csv" className={fieldClass + " mt-1"} disabled={busy}
              onChange={event => setFile(event.target.files?.[0] || null)} />
          </label>
          <button className={buttonClass} disabled={busy || !file}>{busy ? "Importing…" : "Import " + name + " leads"}</button>
        </form>
        {progress && <p role="status" className="mt-3 text-sm text-slate-300">{progress.processed.toLocaleString()} of {progress.total.toLocaleString()} rows processed</p>}
        {imported && <div role="status" className="mt-3 text-sm text-slate-300">
          <p>{imported.imported.toLocaleString()} added · {imported.moved.toLocaleString()} moved into {name} · {imported.assigned.toLocaleString()} assigned · {imported.duplicates.toLocaleString()} duplicates · {imported.otherDesk.toLocaleString()} already in another desk · {imported.rejected.length} rows to review</p>
          {!!imported.rejected.length && <ul className="mt-2 space-y-1 text-amber-200">{imported.rejected.slice(0, 10).map(({ row, reason }, index) =>
            <li key={index}>Row {row} · {reason}</li>)}</ul>}
        </div>}
      </section>
      <section id={owner ? undefined : "team-data"} className={cardClass + " scroll-mt-20"} aria-labelledby="desk-leads">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="desk-leads" className="text-lg font-semibold">{name} {owner ? "leads" : "Data Bank"} <span className="text-sm font-normal text-slate-300">{desk.leads.total.toLocaleString()} · {desk.available?.toLocaleString() ?? "—"} available</span></h2>
          <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
            <label className="text-sm">Search leads<input value={searchInput} placeholder={owner ? undefined : "Name, lead ID or last 5 digits"} onChange={event => setSearchInput(event.target.value)} className={fieldClass + " mt-1"} /></label>
            <button className={secondaryClass}>Search</button>
          </form>
        </div>
        {desk.leads.rows.length ? <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-300"><tr>{["Lead", "Phone", "Source", "Agent", "Status"].map(label => <th scope="col" key={label} className="p-2">{label}</th>)}</tr></thead>
            <tbody>{desk.leads.rows.map(lead => <tr key={lead.id} className="border-t border-slate-700">
              <td className="p-2">{lead.name || lead.leadId}</td>
              <td className="space-y-1 p-2">
                <div>{lead.phone}</div>
                {owner && <MobileEditor existing={!!lead.phone?.trim()} onSave={async phone => {
                  await api.patch(crmApi + "/leads/" + lead.id + "/mobile", { phone, previous: lead.phone?.trim() ? lead.phone : null });
                  refreshDesk();
                }} />}
              </td>
              <td className="p-2">{lead.source}</td>
              <td className="p-2">{desk.agents.find(item => item.id === lead.assignedTo)?.name || "Unassigned"}</td>
              <td className="p-2">{STATUS_LABELS[lead.status] || lead.status}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="mt-3 text-sm text-slate-300">No {name} leads match this view.</p>}
        {(page > 1 || desk.leads.total > desk.leads.limit) && <nav className="mt-3 flex gap-2" aria-label={name + " lead pages"}>
          <button type="button" className={secondaryClass} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button type="button" className={secondaryClass} disabled={page * desk.leads.limit >= desk.leads.total} onClick={() => setPage(page + 1)}>Next</button>
        </nav>}
      </section>
    </> : !deskError && <p role="status" className="text-sm text-slate-300">Loading {name} desk…</p>}
    </>}
  </div>;
}
