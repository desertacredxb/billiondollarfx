"use client";
import { useEffect, useState } from "react";
import api from "../lib/apiClient";

type Totals = { deposits: number; withdrawals: number; pnl: number; bonus: number; unclassifiedCredits: number; unpricedPayouts: number };
type Report = { state: "loading" | "done"; asOf: string; weekFrom: string; day: string; accounts: number | null; checked: number;
  failed: number; tradingReady: boolean; payoutsReady: boolean; daily: Totals; weekly: Totals };
const amount = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const columns = [["deposits", "Deposits"], ["withdrawals", "Withdrawals paid"], ["pnl", "Total client P&L"], ["bonus", "Bonus (net)"]] as const;

export default function BusinessFinance({ day, revision }: { day: string; revision: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setError("");
    setReport(null);
    async function load() {
      try {
        const { data } = await api.get<Report | { state: "waiting" }>(process.env.NEXT_PUBLIC_API_BASE + "/api/operations/report/finance",
          { params: { date: day }, signal: abort.signal, timeout: 15000 });
        if (abort.signal.aborted) return;
        if (data.state !== "waiting") setReport(data);
        if (data.state !== "done") timer = setTimeout(load, 3000);
      } catch {
        if (!abort.signal.aborted) setError("Financial totals are unavailable. Use Update report to try again.");
      }
    }
    void load();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [day, revision]);
  return <section className="rounded-xl border border-slate-700 bg-[#101827] p-5">
    <h2 className="text-xl font-semibold">Daily and weekly financial summary (USD)</h2>
    {error && <p role="alert" className="mt-3 text-amber-200">{error}</p>}
    {!error && (!report || report.state === "loading") && <p role="status" className="my-3 text-sm text-slate-300">
      Reading MT5 deal history{report?.accounts != null ? ` · ${report.checked + report.failed} of ${report.accounts} accounts checked` : "…"}
    </p>}
    {report && <><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="text-slate-300"><tr><th scope="col" className="p-2">Period</th>{columns.map(([key, label]) =>
        <th scope="col" className="p-2 text-right" key={key}>{label}</th>)}</tr></thead>
      <tbody>{(["daily", "weekly"] as const).map(period => <tr key={period} className="border-t border-slate-700">
        <th scope="row" className="p-2">{period === "daily" ? "Daily" : "Week to date"}
          <small className="block whitespace-nowrap font-normal text-slate-400">{period === "daily" ? day : report.weekFrom + " – " + day}</small></th>
        {columns.map(([key]) => {
          const totals = report[period];
          const uncertain = key === "withdrawals" ? totals.unpricedPayouts > 0 : ["deposits", "bonus"].includes(key) && totals.unclassifiedCredits > 0;
          const ready = key === "withdrawals" ? report.payoutsReady : report.tradingReady;
          const value = totals[key];
          return <td key={key} className={"p-2 text-right tabular-nums " + (ready && key === "pnl" ? value < 0 ? "text-red-300" : value > 0 ? "text-green-300" : "" : "")}>
            {ready ? <>{amount.format(value / 100)}{uncertain && <small className="block text-amber-200">Confirmed subtotal</small>}</> :
              report.state === "loading" ? "Checking…" : "Unavailable"}</td>;
        })}
      </tr>)}</tbody></table></div>
      {report.state === "done" && !report.tradingReady && <p className="mt-3 text-sm text-amber-200">MT5 history is incomplete. {report.checked} accounts confirmed{report.accounts === null ? "." : ` out of ${report.accounts}.`}</p>}
      {report.weekly.unclassifiedCredits > 0 && <p className="mt-2 text-sm text-amber-200">{report.weekly.unclassifiedCredits} weekly MT5 credits need classification as a deposit, bonus or adjustment.</p>}
      {report.weekly.unpricedPayouts > 0 && <p className="mt-2 text-sm text-amber-200">{report.weekly.unpricedPayouts} completed payouts have no recorded USD amount.</p>}
      <p className="mt-3 text-xs text-slate-400">Dubai dates. Weeks start Monday. Deposits are posted MT5 deposits and top-ups. P&amp;L uses realized profit on closing and reversing deals in live USD client accounts. Bonus includes posted bonus credits and reversals. Completed payouts use the recorded completion time or, for older records, their last update.</p>
    </>}
  </section>;
}
