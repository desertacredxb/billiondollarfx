"use client";

import { useEffect, useState } from "react";
import api from "../../lib/apiClient";
import { cardClass, crmApi, crmError, dubaiDate, type CountryDesk } from "../../lib/crm";

type TargetRow = {
  id: string;
  name: string;
  metric: "ftd" | "usd" | null;
  joiningDate: string | null;
  eligibleDays: number;
  daysInMonth: number;
  baseTarget: number | null;
  target: number | null;
  achieved: number | null;
  depositCents?: number;
  qualifyingFtds?: number;
  depositsIncomplete: boolean;
  ftdsIncomplete: boolean;
  short: number | null;
  incomplete: boolean;
  extraFtds: number | null;
  extraDepositCents?: number | null;
  depositIncentiveBps?: number | null;
  incentiveCents: number | null;
};

type SalesReport = {
  configured: boolean;
  fromMonth?: string;
  day: string;
  desk?: CountryDesk;
  minDepositCents?: number;
  rateCents?: number;
  rows: TargetRow[];
  unresolved?: string[];
};

const numbers = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const months = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const money = (cents: number) => "USD " + numbers.format(cents / 100);
const formatDate = (date: string) => dates.format(new Date(date + "T00:00:00Z"));

function metric(value: number | null, kind: TargetRow["metric"]) {
  if (value === null) return "—";
  return kind === "usd" ? money(value) : numbers.format(value) + (value === 1 ? " FTD" : " FTDs");
}

export default function SalesTargets({ day, version, team, desk }: { day: string; version: number; team: boolean; desk?: CountryDesk }) {
  const today = dubaiDate();
  const through = day > today ? today : day;
  const [report, setReport] = useState<SalesReport | null>(null);
  const [error, setError] = useState<{ day: string; message: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching || controller.signal.aborted) return;
      fetching = true;
      try {
        const { data } = await api.get<SalesReport>(crmApi + "/sales-targets", {
          params: { day: through, desk }, signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setReport(data);
          setError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError({ day: through, message: crmError(err, "Could not refresh the sales targets.") });
      } finally {
        fetching = false;
      }
    }

    void refresh();
    const interval = through === today ? window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000) : null;
    return () => {
      controller.abort();
      if (interval !== null) window.clearInterval(interval);
    };
  }, [desk, through, today, version]);

  const current = report?.day === through && report.desk === desk ? report : null;
  const currentError = error?.day === through ? error.message : null;
  if (current && !current.configured && !team && !currentError) return null;
  const teamTotals = team ? (["ftd", "usd"] as const).flatMap(kind => {
    const rows = current?.rows.filter(row => row.metric === kind) ?? [];
    if (!rows.length) return [];
    const sum = (field: "target" | "achieved" | "short") => rows.some(row => row[field] === null)
      ? null : rows.reduce((total, row) => total + (row[field] ?? 0), 0);
    return [{ kind, target: sum("target"), achieved: sum("achieved"), short: sum("short") }];
  }) : [];

  return <section id="sales-targets" className={cardClass} aria-labelledby="sales-target-heading">
    <h2 id="sales-target-heading" className="text-lg font-semibold">{team ? "Team sales targets and incentives" : "My sales target and incentive"}</h2>
    <p className="mt-1 text-sm text-slate-300">
      {months.format(new Date(through.slice(0, 7) + "-01T00:00:00Z"))} · Achieved through {formatDate(through)} Dubai
    </p>
    {currentError && <p role="alert" className="mt-2 text-sm text-amber-200">{currentError}{current && " Showing the last confirmed report."}</p>}
    {!current && !currentError && <p role="status" className="mt-2 text-sm text-slate-300">Loading sales targets…</p>}
    {current && !current.rows.length && <p className="mt-2 text-sm text-slate-300">
      {current.fromMonth && through.slice(0, 7) < current.fromMonth
        ? "Sales targets start on " + formatDate(current.fromMonth + "-01") + "."
        : team ? "Sales targets are pending for this month." : "Your sales target is pending."}
    </p>}
    {!!current?.rows.length && <>
      {!!teamTotals.length && <div aria-label="Team sales totals" className="mt-3 grid gap-2 sm:grid-cols-2">
        {teamTotals.map(total => <div className="rounded border border-slate-700 p-3 text-sm" key={total.kind}>
          <h3 className="font-semibold">{total.kind === "usd" ? "Team deposit goals" : "Team FTD goals"}</h3>
          <p className="mt-1 text-slate-300">{metric(total.target, total.kind)} target · {metric(total.achieved, total.kind)} achieved · {metric(total.short, total.kind)} short</p>
        </div>)}
      </div>}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr>{["Staff", "Target", "Deposits achieved", "FTDs achieved", "Short", "Above target", "Incentive"].map(column =>
            <th key={column} className="px-3 py-2" scope="col">{column}</th>)}</tr></thead>
          <tbody>{current.rows.map(row => <tr key={row.id} className="border-t border-slate-700">
            <th scope="row" className="px-3 py-2 font-medium">{team ? row.name : "My sales"}
              {row.eligibleDays < row.daysInMonth && <p className="mt-1 text-xs text-slate-300">
                {row.eligibleDays} of {row.daysInMonth} days{row.joiningDate && " · Joined " + formatDate(row.joiningDate)}
              </p>}
            </th>
            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{row.target === null ? "Target pending" : metric(row.target, row.metric)}
              {row.target !== row.baseTarget && <p className="mt-1 text-xs text-slate-300">Full month {metric(row.baseTarget, row.metric)}</p>}
            </td>
            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{metric(row.depositCents ?? (row.metric === "usd" ? row.achieved : null), "usd")}{row.depositsIncomplete && " confirmed"}</td>
            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{metric(row.qualifyingFtds ?? (row.metric === "ftd" ? row.achieved : null), "ftd")}{row.ftdsIncomplete && " confirmed"}</td>
            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{metric(row.short, row.metric)}</td>
            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{metric(row.incomplete ? null :
              row.metric === "usd" ? row.extraDepositCents ?? null : row.extraFtds, row.metric)}</td>
            <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">
              {row.incentiveCents !== null ? money(row.incentiveCents) : row.metric === null ? "Target pending" :
                row.metric === "usd" && !row.depositIncentiveBps ? "Incentive rate pending" : "Pending verification"}
              {!!row.depositIncentiveBps && <p className="mt-1 text-xs font-normal text-slate-300">
                {numbers.format(row.depositIncentiveBps / 100)}% of deposits above target
              </p>}
            </td>
          </tr>)}</tbody>
        </table>
      </div>
      {current.rateCents !== undefined && current.minDepositCents !== undefined &&
        <p className="mt-3 text-sm text-slate-300">
          {money(current.rateCents)} per qualifying FTD above the adjusted target. Each client's first settled portal deposit counts once at or above {money(current.minDepositCents)}.
        </p>}
    </>}
    {!!current?.unresolved?.length && team && <p role="status" className="mt-2 text-sm text-amber-200">
      CRM account match pending for {current.unresolved.join(", ")}.
    </p>}
  </section>;
}
