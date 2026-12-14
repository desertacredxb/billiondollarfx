import { FinancialCells, FinancialHeaders, useClientFinancials } from "../ClientFinancials";
import { useEffect, useState } from "react";
import api from "../../lib/apiClient";
import { cardClass, crmApi, crmError, fieldClass, secondaryClass, type CountryDesk } from "../../lib/crm";
import { AssignmentSelect, type AssignmentAgent } from "./UserAssignments";

type Row = { id: string; leadId: string; name?: string; phone: string; assignedTo: string | null };
type Page = { rows: Row[]; agents: AssignmentAgent[]; total: number; limit: number; desk?: CountryDesk };

export default function TeamLeadAssignments({ initialSearch, onSaved, desk, version = 0, maskedPhoneSearch = false }: {
  initialSearch: string; onSaved: () => void; desk?: CountryDesk; version?: number; maskedPhoneSearch?: boolean;
}) {
  const [input, setInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [agent, setAgent] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page>();
  const [agents, setAgents] = useState<AssignmentAgent[]>([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const figures = useClientFinancials("leads", desk ? [] : data?.rows.map(row => row.id) || [], revision);
  const reload = () => setRevision(value => value + 1);
  useEffect(() => {
    const ctrl = new AbortController();
    setError(""); setData(undefined);
    api.get<Page>(crmApi + "/lead-assignments", { params: { page, agent, search, desk }, signal: ctrl.signal })
      .then(({ data }) => {
        if (ctrl.signal.aborted) return;
        if (data.desk !== desk) throw new Error("This desk’s lead assignments are unavailable.");
        const last = Math.max(1, Math.ceil(data.total / data.limit));
        if (page > last) { setPage(last); return; }
        setData(data); setAgents(data.agents);
      }).catch(e => { if (!ctrl.signal.aborted) setError(crmError(e, "Lead assignments could not load.")); });
    return () => ctrl.abort();
  }, [page, agent, search, desk, revision, version]);
  return <section id="team-lead-assignments" className={cardClass + " scroll-mt-4"} aria-labelledby="team-lead-assignment-title">
    <h2 id="team-lead-assignment-title" className="text-lg font-semibold">{desk ? "Transfer leads" : "Team lead assignments"}</h2>
    <form className="my-3 flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setSearch(input.trim()); }}>
      <label>Search leads<input className={fieldClass} maxLength={80} value={input} placeholder={maskedPhoneSearch ? "Name, lead ID or last 5 digits" : "Name, phone or lead ID"} onChange={e => setInput(e.target.value)} /></label>
      <button className={secondaryClass}>Search</button>
      <label>Assigned to<select className={fieldClass} value={agent} onChange={e => { setAgent(e.target.value); setPage(1); }}>
        <option value="">All leads</option><option value="unassigned">Unassigned</option>
        {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    </form>
    {notice && <p role="status" className="text-emerald-300">{notice}</p>}
    {error ? <p role="alert">{error} <button className="underline" onClick={reload}>Retry</button></p> : !data ? <p>Loading leads…</p> :
      data.rows.length ? <><div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr><th className="p-2">Lead</th><th className="p-2">Phone</th>{!desk && <FinancialHeaders />}<th className="p-2">Assigned to</th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.id} className="border-t border-slate-700">
          <th scope="row" className="p-2">{row.name || row.leadId}{row.name && <small className="block font-normal">{row.leadId}</small>}</th>
          <td className="p-2">{row.phone}</td>{!desk && <FinancialCells row={figures[row.id]} />}<td className="p-2"><AssignmentSelect current={row.assignedTo} agents={agents} reload={reload} save={async next => {
            await api.patch(crmApi + "/leads/" + row.id + "/assignment", { previous: row.assignedTo, agent: next, ...(desk && { desk }) });
            setNotice("Assigned " + (row.name || row.leadId) + " to " + agents.find(a => a.id === next)?.name + ".");
            reload(); onSaved();
          }} /></td></tr>)}</tbody>
      </table></div>{data.total > data.limit && <nav aria-label="Assignment pages" className="mt-3 flex items-center gap-3">
        <button className={secondaryClass} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {Math.ceil(data.total / data.limit)}</span>
        <button className={secondaryClass} disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button></nav>}</> : <p>No eligible leads found.</p>}
  </section>;
}
