"use client";

import { Fragment, useEffect, useState } from "react";
import api from "../lib/apiClient";

export type FinancialScope = "leads" | "users" | "ib" | "portal";
type Account = { login: string; state: "loading" | "ready" | "unavailable"; deposit?: number | null;
  withdrawal?: number | null; net?: number | null; balance?: number | null; paymentRecordsOnly?: boolean; refreshing?: boolean; checkedAt?: string | null };
export type ClientFigures = { accounts?: Account[]; restricted?: boolean; unavailable?: boolean };
export type Figures = Record<string, ClientFigures>;
const columns = [["login", "Trading ID"], ["deposit", "Deposit"], ["withdrawal", "Withdrawal"], ["net", "Net"], ["balance", "Balance"]] as const;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function useClientFinancials(scope: FinancialScope, ids: string[], revision = 0) {
  const key = [...new Set(ids.filter(Boolean))].sort().join(",");
  const requestKey = [scope, key, revision].join("|");
  const [result, setResult] = useState<{ key: string; rows: Figures }>({ key: "", rows: {} });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let timer: number;
    let inFlight = false;
    async function load() {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true; window.clearTimeout(timer);
      let pending = false;
      if (!document.hidden) {
        const list = key.split(",");
        const rows: Figures = {};
        for (let i = 0; i < list.length; i += 80) {
          const chunk = list.slice(i, i + 80);
          const path = scope === "portal" ? "/api/ib/connections/financials" : "/api/crm/client-financials";
          try {
            const { data } = await api.get<Figures>(process.env.NEXT_PUBLIC_API_BASE + path, {
              params: { ids: chunk.join(","), scope }, signal: controller.signal, timeout: 15000,
            });
            Object.assign(rows, data);
            pending ||= Object.values(data).some(r => r.accounts?.some(a => a.state === "loading" || a.refreshing));
          } catch (e) {
            if (controller.signal.aborted) return;
            const denied = api.isAxiosError(e) && e.response?.status === 403;
            for (const id of chunk) rows[id] = denied ? { restricted: true } : { unavailable: true };
          }
        }
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, rows });
      }
      inFlight = false;
      if (!controller.signal.aborted) timer = window.setTimeout(load, pending ? 3000 : 60000);
    }
    void load();
    const visible = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", visible);
    return () => { controller.abort(); window.clearTimeout(timer); document.removeEventListener("visibilitychange", visible); };
  }, [scope, key, requestKey]);
  return result.key === requestKey ? result.rows : {};
}

export function FinancialHeaders() {
  return <>{columns.map(([field, title]) => <th scope="col" className="whitespace-nowrap px-3 py-2 text-left" key={field}>
    {title}{field !== "login" && " (USD)"}</th>)}</>;
}

function value(row: ClientFigures | undefined, field: typeof columns[number][0]) {
  if (!row) return "Checking…";
  if (row.restricted) return "Restricted";
  if (row.unavailable) return "Unavailable";
  if (!row.accounts?.length) return field === "login" ? "Pending" : "—";
  return row.accounts.map(a => {
    const n = field === "login" ? null : a[field];
    const label = field === "login" ? a.login : a.state === "loading" ? "Checking…" : typeof n !== "number" ? "Unavailable"
      : usd.format(field === "balance" ? n : n / 100);
    const fallback = a.paymentRecordsOnly && (field === "deposit" || field === "net") && typeof n === "number";
    return <span className="block whitespace-nowrap" key={a.login} title={field === "balance" && a.checkedAt
      ? "Checked " + new Date(a.checkedAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" }) + " Dubai" : undefined}>
      {label}{fallback && <small className="ml-1 text-amber-200" title="Based on confirmed payment records. Manual deposits may be missing.">Payment records</small>}
    </span>;
  });
}

export function FinancialCells({ row }: { row?: ClientFigures }) {
  return <>{columns.map(([field]) => <td key={field} className="px-3 py-2 align-top tabular-nums">{value(row, field)}</td>)}</>;
}

export function FinancialDetails({ row }: { row?: ClientFigures }) {
  return <div className="mt-2 overflow-x-auto"><table aria-label="Client trading figures" className="text-left text-xs">
    <thead><tr><FinancialHeaders /></tr></thead><tbody><tr><FinancialCells row={row} /></tr></tbody>
  </table></div>;
}

export function FinancialCard({ row }: { row?: ClientFigures }) {
  return <span className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 text-xs tabular-nums">{columns.map(([field, title]) =>
    <Fragment key={field}><span className="text-slate-400">{title}</span><span>{value(row, field)}</span></Fragment>)}</span>;
}
