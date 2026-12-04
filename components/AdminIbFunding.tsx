"use client";

import { useEffect, useState } from "react";
import { authenticatedFetch } from "../lib/apiClient";

import { AccountBalances, useIbBalances, type BalanceScope } from "./IbTradingBalances";

type Cashflow = { deposit: number | null; withdrawal: number | null; net: number | null };
type Client = Cashflow & {
  id: string; name: string; email: string; accounts: string[]; lots: number | null; symbols: string[] | null; paymentRecordsOnly: boolean;
};
type Report = { clients: Client[]; totals: Cashflow; paymentRecordsOnly: boolean };

const columns = [["deposit", "Deposit"], ["withdrawal", "Withdrawal"], ["net", "Net"]] as const;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const amount = (cents: number | null) => typeof cents === "number" && Number.isSafeInteger(cents) ? usd.format(cents / 100) : "Unavailable";
const cell = "px-3 py-2";
const numeric = cell + " text-right tabular-nums whitespace-nowrap";
const netColor = (value: number | null) => value != null && value < 0 ? " text-red-300" : "";

export default function AdminIbFunding({ ibId = "", scope = "admin" }: { ibId?: string; scope?: BalanceScope }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const balances = useIbBalances(report?.clients || [], scope, revision, ibId);
  useEffect(() => {
    const controller = new AbortController();
    setReport(null);
    setError("");
    async function load() {
      try {
        const path = scope === "admin" ? "/api/ib/" + encodeURIComponent(ibId) + "/funding-report"
          : scope === "staff" ? "/api/crm/my-ib/funding" : scope === "portal" ? "/api/ib/connections/funding"
          : "/api/crm/ib-reports/" + encodeURIComponent(ibId) + "/funding";
        const res = await authenticatedFetch(process.env.NEXT_PUBLIC_API_BASE + path,
          { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error(res.status === 403 ? "Client, IB and finance access are required to view this report." : "Unable to load this IB report.");
        const data: Report = await res.json();
        if (!Array.isArray(data?.clients) || !data.totals) throw new Error("Unable to read this IB report.");
        if (!controller.signal.aborted) setReport(data);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load this IB report.");
      }
    }
    void load();
    return () => controller.abort();
  }, [ibId, scope, revision]);

  return <section aria-label="IB client funding">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xl font-semibold text-[var(--primary)]">Clients &amp; Trading Stats</h3>
      <button type="button" className="rounded border border-gray-600 px-3 py-1 text-sm disabled:opacity-50"
        disabled={!report && !error} onClick={() => setRevision(n => n + 1)}>Refresh</button>
    </div>
    {error ? <p role="alert">{error}</p> : !report ? <p role="status">Loading client funding…</p> : <>
      <p className="mb-3 text-sm text-gray-300">Total clients <strong>{report.clients.length}</strong> · All-time funding in USD</p>
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
        {columns.map(([key, label]) => <div key={key} className="rounded-lg border border-gray-600 bg-[#111827] p-3">
          <p className="text-sm text-gray-300">{label}</p>
          <strong className={"text-lg tabular-nums" + (key === "net" ? netColor(report.totals.net) : "")}>{amount(report.totals[key])}</strong>
        </div>)}
      </div>
      <p className="mt-2 text-xs text-gray-300">Net = deposits − completed withdrawals. Bonuses are excluded.</p>
      {report.paymentRecordsOnly && <p className="mt-2 text-sm text-amber-200">* An unreconciled MT5 history uses confirmed payment credits where available. Totals with these credits may exclude manual deposits.</p>}
      {report.clients.length === 0 ? <p className="mt-4">No clients connected to this IB.</p> : <>
        <div className="mt-4 space-y-3 md:hidden">
          {report.clients.map(c => <article key={c.id} className="rounded-lg border border-gray-600 p-3">
            <h4 className="font-semibold">{c.name}</h4><p className="break-all text-xs text-gray-300">{c.email}</p>
            <div className="mt-2 text-sm"><strong>Trading ID · Balance (USD)</strong>{c.accounts.length ? c.accounts.map(login => <div key={login} className="flex justify-between gap-2"><span>{login}</span><AccountBalances id={c.id} accounts={[login]} balances={balances} /></div>) : <p>Pending</p>}</div>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
              {columns.map(([key, label]) => <div key={key} className="contents"><dt>{label}</dt>
                <dd className={"text-right tabular-nums" + (key === "net" ? netColor(c.net) : "")}>{amount(c[key])}{c.paymentRecordsOnly && key !== "withdrawal" ? "*" : ""}</dd></div>)}
              <dt>Symbols this month</dt><dd className="text-right">{c.symbols?.join(", ") || (c.symbols ? "—" : "Unavailable")}</dd>
              <dt>Lots this month</dt><dd className="text-right">{c.lots?.toFixed(2) ?? "Unavailable"}</dd>
            </dl>
          </article>)}
        </div>
        <div className="mt-4 hidden overflow-x-auto md:block"><table className="w-full text-left text-sm">
          <thead className="bg-[#111827] text-gray-300"><tr>
            <th className={cell}>Client name</th>{scope !== "portal" && <th className={cell}>Email</th>}<th className={cell}>Trading ID</th><th className={numeric}>Balance (USD)</th>
            {columns.map(([key,label]) => <th className={numeric} key={key}>{label}</th>)}
            <th className={cell}>Symbols this month</th><th className={numeric}>Lots this month</th>
          </tr></thead><tbody>{report.clients.map(c => <tr key={c.id} className="border-b border-gray-700">
            <th scope="row" className={cell}>{c.name}</th>{scope !== "portal" && <td className={cell}>{c.email}</td>}<td className={cell}>{c.accounts.length ? <ul className="space-y-1">{c.accounts.map(id => <li key={id}>{id}</li>)}</ul> : "Pending"}</td><td className={numeric}><AccountBalances id={c.id} accounts={c.accounts} balances={balances} /></td>
            {columns.map(([key]) => <td key={key} className={numeric + (key === "net" ? netColor(c.net) : "")}>{amount(c[key])}{c.paymentRecordsOnly && key !== "withdrawal" ? "*" : ""}</td>)}
            <td className={cell}>{c.symbols?.join(", ") || (c.symbols ? "—" : "Unavailable")}</td><td className={numeric}>{c.lots?.toFixed(2) ?? "Unavailable"}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
    </>}
  </section>;
}
