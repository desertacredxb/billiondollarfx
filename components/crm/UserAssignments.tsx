"use client";

import { FinancialDetails, useClientFinancials } from "../ClientFinancials";
import { useEffect, useState } from "react";
import api from "../../lib/apiClient";
import MobileEditor from "./MobileEditor";
import { canCallLead, crmApi, crmError, fieldClass, OUTCOME_LABELS, secondaryClass, type Lead } from "../../lib/crm";

export type AssignmentAgent = { id: string; name: string };
type Options = { agents: AssignmentAgent[]; assignments: Record<string, string | null> };
export function useUserAssignments(ids: string) {
  const [data, setData] = useState<Options>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setData(undefined); setError("");
    if (ids) api.get<Options>(crmApi + "/client-assignments", { params: { ids }, signal: ctrl.signal })
      .then(res => { if (!ctrl.signal.aborted) setData(res.data); })
      .catch(e => { if (!ctrl.signal.aborted) setError(crmError(e, "Assignments unavailable.")); });
    return () => ctrl.abort();
  }, [ids, revision]);
  return { data, error, retry: () => setRevision(n => n + 1), saved: (id: string, agent: string) =>
    setData(prev => prev && ({ ...prev, assignments: { ...prev.assignments, [id]: agent } })) };
}

export function UserAssignment({ id, state }: { id: string; state: ReturnType<typeof useUserAssignments> }) {
  const current = state.data?.assignments[id];
  if (state.error) return <div role="alert">{state.error} <button onClick={state.retry} className="underline">Reload</button></div>;
  if (current === undefined || !state.data) return <>Loading…</>;
  return <AssignmentSelect current={current} agents={state.data.agents} reload={state.retry} save={async agent => {
    const { data } = await api.patch(crmApi + "/client-assignments/" + id, { agent, previous: current });
    state.saved(id, data.assignedTo);
  }} />;
}

export function AssignmentSelect({ current, agents, save, reload }: {
  current: string | null; agents: AssignmentAgent[]; save: (agent: string) => Promise<void>; reload: () => void;
}) {
  const [agent, choose] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (!agent || busy || agent === current) return;
    setBusy(true);
    try { await save(agent); choose(""); }
    catch (e) { setError(crmError(e, "Assignment could not be saved.")); }
    finally { setBusy(false); }
  }
  if (error) return <div role="alert">{error} <button onClick={() => { setError(""); choose(""); reload(); }} className="underline">Reload</button></div>;
  return <div className="min-w-40 space-y-1">
    <span className="block">{current ? agents.find(a => a.id === current)?.name || "Inactive agent" : "Unassigned"}</span>
    <select aria-label="Assign to agent" className={fieldClass} disabled={busy} value={agent} onChange={e => choose(e.target.value)}>
      <option value="">Assign to…</option>{agents.filter(a => a.id !== current).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
    {agent && <button type="button" className={secondaryClass} disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : "Save assignment"}</button>}
  </div>;
}

export function AssignedUsers({ onOpen, version }: { onOpen: (lead: Lead) => void; version: number }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [data, setData] = useState<{ rows: { id: string; name: string; phone: string; email: string; lead?: Lead | null; canAddMobile?: boolean }[]; total: number; limit: number }>();
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setData(undefined); setError("");
    api.get(crmApi + "/my-assigned-users", { params: { page, search }, signal: ctrl.signal })
      .then(r => { if (!ctrl.signal.aborted) setData(r.data); })
      .catch(e => { if (!ctrl.signal.aborted) setError(crmError(e, "Assigned users could not load.")); });
    return () => ctrl.abort();
  }, [page, search, revision, version]);
  const financials = useClientFinancials("users", data?.rows.map(u => u.id) || []);
  return <section className="my-4 space-y-3 rounded-lg border border-slate-700 p-4"><h3 className="font-semibold">My assigned users</h3>
    <input aria-label="Search assigned users" placeholder="Search assigned users" className={fieldClass} value={search} onChange={e => {setSearch(e.target.value); setPage(1);}} />
    {error ? <p role="alert">{error} <button onClick={() => refresh(n => n + 1)}>Retry</button></p> : !data ? <p>Loading…</p> : <>
      {data.rows.length ? <ul className="divide-y divide-slate-700">{data.rows.map(u => <li key={u.id} className="py-2"><strong>{u.name}</strong> · {u.phone} · {u.email}
        <FinancialDetails row={financials[u.id]} />
        {u.lead ? <div className="mt-1 flex items-center gap-2">
          <button type="button" className={secondaryClass} onClick={() => { if (u.lead) onOpen(u.lead); }}>{canCallLead(u.lead) ? "Open to call" : "View"}</button>
          {!canCallLead(u.lead) && <span>Closed{u.lead.outcome ? " · " + OUTCOME_LABELS[u.lead.outcome] : ""}</span>}
        </div> : u.canAddMobile ? <div className="mt-1"><MobileEditor onSave={async phone => {
          const { data: saved } = await api.patch<{ lead: Lead }>(crmApi + "/my-assigned-users/" + u.id + "/mobile", { phone });
          setData(current => current && ({ ...current, rows: current.rows.map(row =>
            row.id === u.id ? { ...row, phone: saved.lead.phone, lead: saved.lead, canAddMobile: false } : row) }));
          onOpen(saved.lead);
        }} /></div> : <p className="mt-1 text-sm text-slate-400">No linked calling lead available.</p>}
      </li>)}</ul> : <p>No assigned users found.</p>}
      {(page > 1 || data.total > data.limit) && <div className="flex gap-4"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button></div>}
    </>}
  </section>;
}
