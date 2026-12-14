"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import api from "../../../../lib/apiClient";
import { managerPermissions, type AdminPermission } from "../../../../lib/adminAccess";
import { useAdminSession } from "../../../../lib/adminSession";

import AgentDialerForm, { type AgentLine } from "../../../../components/crm/AgentDialerForm";

type SalesMetric = "ftd" | "usd";
type CrmTargets = { dailyCalls: number; joiningDate: string | null; sales?: { metric: SalesMetric; monthlyTarget: number } };
interface StaffUser extends AgentLine { canEditAccount?: boolean; id: string; email: string; fullName: string; role: "owner" | "manager"; enabled: boolean; permissions: AdminPermission[]; setupComplete: boolean; lastLoginAt: string | null; crmTargets?: CrmTargets }
const fieldClass = "mt-2 w-full rounded-lg border border-slate-600 bg-[#080f1c] p-3 text-white";
const defaultTargets = { dailyCalls: "90", joiningDate: "", metric: "" as SalesMetric | "", monthly: "" };
export default function StaffUsers() {
  const session = useAdminSession();
  const owner = session?.role === "owner";
  const [users, setUsers] = useState<StaffUser[]>([]), [page, setPage] = useState(1), [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState(""), [email, setEmail] = useState("");
  const [permissions, setPermissions] = useState<AdminPermission[]>(["support", "enquiries"]);
  const [editing, setEditing] = useState<StaffUser | null>(null);
  const [ftdEdit, setFtdEdit] = useState<{ id: string; previous: number; value: string } | null>(null);
  const [targets, setTargets] = useState(defaultTargets);
  const setAgentTargets = !editing && (!owner || (permissions.includes("crm") && !permissions.includes("crm_staff")));
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const { data } = await api.get(`${process.env.NEXT_PUBLIC_API_BASE}/api/staff?page=${page}&archived=${archived}`); setUsers(data.data); setPages(data.pages); }
    catch { setError("Unable to load staff accounts. Please try again."); }
    finally { setLoading(false); }
  }, [page, archived]);
  useEffect(() => { void load(); }, [load]);
  function reset() { setEditing(null); setName(""); setEmail(""); setPermissions(["support", "enquiries"]); setTargets(defaultTargets); }
  function edit(user: StaffUser) { setEditing(user); setName(user.fullName); setEmail(user.email); setPermissions(user.permissions); setMessage(""); setError(""); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const fullName = name.trim();
      const crmTargets: CrmTargets | undefined = setAgentTargets ? {
        dailyCalls: Number(targets.dailyCalls), joiningDate: targets.joiningDate || null,
        ...(targets.metric && { sales: { metric: targets.metric, monthlyTarget: targets.metric === "usd" ? Math.round(Number(targets.monthly) * 100) : Number(targets.monthly) } }),
      } : undefined;
      const result = editing
        ? await api.patch(`${process.env.NEXT_PUBLIC_API_BASE}/api/staff/${editing.id}`, owner ? { fullName, permissions } : { fullName })
        : await api.post(`${process.env.NEXT_PUBLIC_API_BASE}/api/staff`, { fullName, email: email.trim(), permissions: owner ? permissions : ["crm"], ...(crmTargets && { crmTargets }) });
      setMessage(result.data.message); reset(); await load();
    } catch (err) { setError(api.isAxiosError(err) ? err.response?.data?.message || "Unable to save this manager." : "Unable to save this manager."); }
    finally { setBusy(false); }
  }
  async function saveFtd(event: FormEvent) {
    event.preventDefault();
    if (!ftdEdit || busy) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await api.patch(`${process.env.NEXT_PUBLIC_API_BASE}/api/staff/${ftdEdit.id}`, {
        previousTarget: ftdEdit.previous, monthlyFtdTarget: Number(ftdEdit.value),
      });
      setMessage(result.data.message); setFtdEdit(null); await load();
    } catch (err) {
      setError(api.isAxiosError(err) ? err.response?.data?.message || "Unable to save the FTD target." : "Unable to save the FTD target.");
    } finally { setBusy(false); }
  }
  async function toggle(user: StaffUser) {
    if (busy) return;
    setBusy(true); setMessage(""); setError("");
    try { const { data } = await api.patch(`${process.env.NEXT_PUBLIC_API_BASE}/api/staff/${user.id}`, { enabled: !user.enabled }); setMessage(data.message); await load(); }
    catch { setError("Unable to change manager access. Please try again."); }
    finally { setBusy(false); }
  }
  async function changeArchive(user: StaffUser) {
    if (busy || user.enabled) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await api.patch(`${process.env.NEXT_PUBLIC_API_BASE}/api/staff/${user.id}`, { archived: !archived });
      setMessage(result.data.message); reset(); await load();
    } catch { setError("Unable to update the staff archive. Refresh and try again."); }
    finally { setBusy(false); }
  }
  if (!session || (!owner && !session.permissions.includes("crm_staff"))) return null;
  return <div className="mx-auto max-w-7xl space-y-7">
    <header><h1 className="text-3xl font-semibold">{owner ? "Staff users" : "CRM team"}</h1><p className="mt-2 max-w-3xl leading-7 text-slate-300">{owner ? "Give each staff member their own login and select their permissions." : "Create CRM agents, manage their accounts and assign their 9ance lines."} Staff verify their own email and set their password at first sign-in.</p></header>
    {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-950/30 p-4">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-4">{message}</p>}
    <div className="grid items-start gap-7 xl:grid-cols-[minmax(0,1fr)_380px]">
      <section className="min-w-0 rounded-xl border border-slate-700 bg-[#101827] p-5"><h2 className="text-xl font-semibold">{owner ? "Administrator accounts" : "CRM agents"}</h2><p className="mt-2 text-sm text-slate-400">Disabling a manager or changing permissions invalidates their sessions and pending sign-in codes.</p>
        {owner && <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} disabled={busy}
          onChange={event => { setPage(1); setArchived(event.target.checked); reset(); }} />Show archived accounts</label>}
        {loading ? <p role="status" className="py-8">Loading accounts…</p> : users.length === 0 ? <p className="py-8 text-slate-400">No staff accounts found.</p> : <ul className="mt-5 divide-y divide-slate-700">{users.map(user => <li key={user.id} className="py-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{user.fullName} <span className="ml-2 rounded bg-slate-700 px-2 py-1 text-xs capitalize">{owner ? user.role : "CRM agent"}</span></p><p className="mt-2 break-all text-sm text-slate-300">{user.email}</p><p className="mt-2 text-xs text-slate-400">{user.enabled ? user.setupComplete ? "Active" : "Awaiting first sign-in" : "Disabled"} · Last sign-in: {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" }) + " Dubai" : "Not signed in yet"}</p></div>
          {user.role === "manager" && !archived && (owner || user.canEditAccount) && <div className="flex gap-3 text-sm"><button type="button" disabled={busy} onClick={() => edit(user)} className="rounded border border-slate-500 px-3 py-2 disabled:opacity-50">{owner ? "Edit permissions" : "Edit name"}</button><button type="button" disabled={busy} onClick={() => toggle(user)} className="rounded border border-slate-500 px-3 py-2 disabled:opacity-50">{user.enabled ? "Disable" : "Enable"}</button></div>}
          {owner && user.role === "manager" && !user.enabled && <button type="button" disabled={busy}
            onClick={() => changeArchive(user)} className="rounded border border-slate-500 px-3 py-2 text-sm">{archived ? "Restore staff user" : "Archive staff user"}</button>}</div>
          {owner && <p className="mt-3 text-sm text-slate-400">{user.role === "owner" ? "All permissions, staff management and activity history" : user.permissions.map(permission => managerPermissions[permission]).join(" · ")}</p>}
          {user.crmTargets && <p className="mt-2 text-sm text-slate-300">
            {user.crmTargets.dailyCalls} unique calls per working day
            {user.crmTargets.sales?.metric && " · " + (user.crmTargets.sales.metric === "ftd"
              ? user.crmTargets.sales.monthlyTarget + " monthly FTDs"
              : "USD " + (user.crmTargets.sales.monthlyTarget / 100).toLocaleString("en-GB") + " monthly deposit target")}
          </p>}
          {owner && !archived && user.role === "manager" && user.permissions.includes("crm") && !user.permissions.includes("crm_staff") && user.crmTargets?.sales?.metric === "ftd" && (
            ftdEdit?.id === user.id ? <form onSubmit={saveFtd} className="mt-3 flex flex-wrap items-end gap-3">
              <label>Monthly FTD target<input autoFocus required type="number" min={1} step={1} className={fieldClass}
                value={ftdEdit.value} onChange={event => setFtdEdit({ ...ftdEdit, value: event.target.value })} /></label>
              <button disabled={busy} type="submit" className="rounded border px-3 py-2">Save target</button>
              <button disabled={busy} type="button" onClick={() => setFtdEdit(null)}>Cancel</button>
            </form> : <button type="button" disabled={busy} className="mt-2 rounded border border-slate-500 px-3 py-2 text-sm"
              onClick={() => { const previous = user.crmTargets!.sales!.monthlyTarget; setFtdEdit({ id: user.id, previous, value: String(previous) }); }}>Edit FTD target</button>
          )}
          {!owner && user.enabled && <details className="mt-3 rounded border border-slate-600 p-3">
            <summary className="cursor-pointer text-sm">{user.indiaVoiceDeskphone ? "Edit 9ance dialer" : "Add 9ance dialer"}</summary>
            <AgentDialerForm agent={user} onSave={() => { setMessage("9ance dialer saved for " + user.fullName + "."); void load(); }} />
          </details>}
        </li>)}</ul>}
        {pages > 1 && <div className="mt-4 flex items-center justify-between text-sm"><button disabled={page === 1 || loading} onClick={() => setPage(page - 1)} className="rounded border px-3 py-2 disabled:opacity-40">Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage(page + 1)} className="rounded border px-3 py-2 disabled:opacity-40">Next</button></div>}
      </section>
      <form onSubmit={save} className="space-y-5 rounded-xl border border-slate-700 bg-[#101827] p-6"><h2 className="text-xl font-semibold">{editing ? (owner ? "Edit manager" : "Edit CRM agent") : (owner ? "Add manager" : "Add CRM agent")}</h2>
        <label className="block text-sm">Full name<input required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={event => setName(event.target.value)} className={fieldClass} /></label>
        <label className="block text-sm">Staff email<input required type="email" maxLength={254} autoComplete="email" disabled={!!editing} value={email} onChange={event => setEmail(event.target.value)} className={`${fieldClass} disabled:opacity-60`} /></label>
        {owner && <>
        <button type="button" onClick={() => setPermissions(["crm"])} className="rounded border border-slate-500 px-3 py-2 text-left text-sm">Use CRM-only access</button>
        <fieldset><legend className="mb-3 text-sm font-semibold">Allowed access</legend><div className="space-y-3">{Object.entries(managerPermissions).map(([key, label]) => <label key={key} className="flex items-start gap-3 text-sm"><input type="checkbox" checked={permissions.includes(key as AdminPermission)} onChange={event => setPermissions(previous => event.target.checked ? [...previous, key as AdminPermission] : previous.filter(value => value !== key))} className="mt-0.5 h-4 w-4 accent-[#d6b659]" /><span>{label}</span></label>)}</div></fieldset>
        <p className="text-xs leading-5 text-slate-400">Finance permission includes payment approvals and balance operations.</p>
        </>}
        {setAgentTargets && <fieldset className="space-y-3 border-t border-slate-700 pt-4">
          <legend className="pr-2 text-sm font-semibold">CRM targets</legend>
          <label className="block text-sm">Daily unique connected calls<input required type="number" min={1} step={1}
            value={targets.dailyCalls} onChange={event => setTargets({ ...targets, dailyCalls: event.target.value })} className={fieldClass} /></label>
          <label className="block text-sm">Joining date<input type="date" required={!!targets.metric} value={targets.joiningDate}
            onChange={event => setTargets({ ...targets, joiningDate: event.target.value })} className={fieldClass} /></label>
          <label className="block text-sm">Monthly sales target<select value={targets.metric} className={fieldClass} onChange={event => {
            const metric = event.target.value as SalesMetric | "";
            setTargets({ ...targets, metric, monthly: "" });
          }}>
            <option value="">Set later</option>
            <option value="ftd">Qualifying FTDs</option>
            <option value="usd">Settled deposits (USD)</option>
          </select></label>
          {targets.metric && <label className="block text-sm">{targets.metric === "ftd" ? "Full-month FTD target" : "Full-month deposit target (USD)"}
            <input required type="number" min={targets.metric === "ftd" ? 1 : 0.01} step={targets.metric === "ftd" ? 1 : 0.01}
              value={targets.monthly} onChange={event => setTargets({ ...targets, monthly: event.target.value })} className={fieldClass} />
          </label>}
        </fieldset>}
        <button type="submit" disabled={busy || (owner && !permissions.length)} className="w-full rounded-lg bg-[#d6b659] px-4 py-3 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : editing ? "Save changes" : owner ? "Add manager" : "Add CRM agent"}</button>
        {editing && <button type="button" disabled={busy} onClick={reset} className="w-full text-sm underline">Cancel editing</button>}
      </form>
    </div>
  </div>;
}
