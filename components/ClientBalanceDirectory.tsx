"use client";

import { useEffect, useState } from "react";
import { useUserAssignments, UserAssignment } from "./crm/UserAssignments";
import api from "../lib/apiClient";
import { FinancialHeaders, FinancialCells, useClientFinancials } from "./ClientFinancials";

type Directory = { rows: { _id: string; fullName: string }[]; total: number; limit: number };

export default function ClientBalanceDirectory({ canAssign = false }: { canAssign?: boolean } = {}) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Directory | null>(null);
  const [error, setError] = useState(false);
  const ids = data?.rows.map(row => row._id).join(",") || "";
  const balances = useClientFinancials("users", data?.rows.map(row => row._id) || [], revision);
  const assignments = useUserAssignments(canAssign ? ids : "");
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(false);
    api.get<Directory>(process.env.NEXT_PUBLIC_API_BASE + "/api/mt5/balance-directory", {
      params: { search, page }, signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const last = Math.max(1, Math.ceil(data.total / data.limit));
      if (page > last) setPage(last);
      else setData(data);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [search, page, revision]);
  const button = "rounded-lg border border-slate-600 px-4 py-2 text-sm disabled:opacity-50";
  return <section className="space-y-5">
    <h1 className="text-3xl font-semibold">Users</h1>
    <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setPage(1); setSearch(input.trim()); }}>
      <label className="text-sm">Client name<input className="mt-1 block rounded border border-slate-600 bg-slate-950 p-2" maxLength={100} value={input} onChange={e => setInput(e.target.value)} /></label>
      <button className={button}>Search</button>
      <button type="button" className={button} onClick={() => setRevision(n => n + 1)}>Refresh balances</button>
    </form>
    {error ? <p role="alert">The client list could not load. Use Refresh balances to try again.</p> :
      !data ? <p role="status">Loading clients…</p> : <>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead className="bg-slate-800"><tr><th scope="col" className="p-3">Full name</th><FinancialHeaders />{canAssign && <th scope="col" className="p-3">Assigned to</th>}</tr></thead>
          <tbody>{data.rows.map(row => <tr key={row._id} className="border-b border-slate-700">
            <th scope="row" className="px-4 py-3 font-medium">{row.fullName}</th><FinancialCells row={balances[row._id]} />
            {canAssign && <td className="p-4"><UserAssignment id={row._id} state={assignments} /></td>}
          </tr>)}{!data.rows.length && <tr><td className="p-4" colSpan={canAssign ? 7 : 6}>No clients found.</td></tr>}</tbody>
        </table></div>
        {data.total > data.limit && <nav className="flex items-center gap-3" aria-label="Client pages">
          <button className={button} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {Math.ceil(data.total / data.limit)}</span>
          <button className={button} disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </nav>}
      </>}
  </section>;
}
