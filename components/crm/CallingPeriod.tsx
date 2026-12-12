"use client";

import { useEffect, useState } from "react";
import api from "../../lib/apiClient";
import { cardClass, crmApi, crmError, dubaiTime, fieldClass, type CountryDesk } from "../../lib/crm";

type Counts = {
  connected: number; unique: number; monthlyTarget: number | null; pending: number | null;
  targetToDate: number | null; shortToDate: number | null;
  dayConnected: number; dayUnique: number; dayTarget: number | null; dayShort: number | null;
};
type CallRow = Counts & { id: string; name: string };
type CallPeriod = { from: string; through: string; until: string; desk?: CountryDesk; callRecordsAvailable?: boolean;
  scheduleFetchedAt?: string; scheduleStale?: boolean;
  rows: CallRow[]; teamTotals: Counts & { scheduled: number; accounts: number; provisional?: boolean; dayProvisional?: boolean } };
const dayColumns = [
  ["dayTarget", "Target"], ["dayUnique", "Achieved"], ["dayShort", "Short"], ["dayConnected", "Connected calls"],
] as const;
const monthColumns = [
  ["monthlyTarget", "Target"], ["unique", "Achieved"], ["pending", "Short"],
  ["targetToDate", "Target through date"], ["shortToDate", "Short through date"], ["connected", "Connected calls"],
] as const;
const number = new Intl.NumberFormat("en-GB");
const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateLabel = (day: string) => dates.format(new Date(day + "T00:00:00Z"));
const display = (value: number | null | undefined) => value == null ? "—" : number.format(value);
const scheduledTargets = new Set<keyof Counts>(["dayTarget", "monthlyTarget", "targetToDate"]);

function endingMonth(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + Number(date >= 21), 1)).toISOString().slice(0, 7);
}

export default function CallingPeriod({ day, today, team, version, desk }: { day: string; today: string; team: boolean; version: number; desk?: CountryDesk }) {
  const [open, setOpen] = useState(true);
  const [view, setView] = useState<"day" | "month">("month");
  const [period, setPeriod] = useState<"calendar" | "payroll">("calendar");
  const pageDay = day > today ? today : day;
  const pageSelection = pageDay === today ? "live" : pageDay;
  const [selection, setSelection] = useState<{ pageSelection: string; date: string | null }>({ pageSelection, date: null });
  const through = selection.pageSelection === pageSelection ? selection.date ?? pageDay : pageDay;
  const calendar = period === "calendar" && through >= "2026-12-01";
  const month = calendar ? through.slice(0, 7) : endingMonth(through);
  const latestMonth = calendar ? today.slice(0, 7) : endingMonth(today);
  const columns = view === "day" ? dayColumns : monthColumns;
  const [report, setReport] = useState<CallPeriod | null>(null);
  const [error, setError] = useState("");
  const allowed = through >= "2026-11-21" && through <= today;
  const selectDay = (date: string) => { if (date) setSelection({ pageSelection, date: date === pageDay ? null : date }); };
  function selectMonth(value: string) {
    if (!value) return;
    if (value === latestMonth) return selectDay(today);
    if (!calendar) return selectDay(value + "-20");
    const [year, month] = value.split("-").map(Number);
    selectDay(new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10));
  }
  useEffect(() => {
    if (!open || !allowed) return;
    const controller = new AbortController();
    let reading = false;
    setError("");
    async function load() {
      if (reading || document.hidden || controller.signal.aborted) return;
      reading = true;
      try {
        const { data } = await api.get<CallPeriod>(crmApi + "/calling-period", { params: { through, period: calendar ? "calendar" : undefined, desk }, signal: controller.signal });
        if (!controller.signal.aborted) {
          setReport(data);
          setError("");
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(crmError(err, "Could not refresh the calling report."));
      } finally { reading = false; }
    }
    void load();
    const timer = through === today ? window.setInterval(load, 15_000) : undefined;
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [allowed, calendar, desk, open, through, today, version]);
  const current = report?.through === through && report.desk === desk && (calendar ? report.from.endsWith("-01") : report.from.endsWith("-21")) ? report : null;
  const rows = current?.rows || [];
  const totals = current?.teamTotals;
  const provisional = view === "day" ? totals?.dayProvisional : totals?.provisional;
  const valueFor = (row: Counts, key: keyof Counts) => display(current?.callRecordsAvailable === false && !scheduledTargets.has(key) ? null : row[key]);
  return <section id="monthly-calling" className={cardClass} aria-label="Calling target report">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className="text-lg font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {team ? "Team calling targets" : "My calling targets"} {open ? "▴" : "▾"}
      </button>
      {open && <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Report view" className="flex gap-1">
          {(["day", "month"] as const).map(mode => <button key={mode} type="button" aria-pressed={view === mode}
            className={"rounded px-3 py-2 text-sm " + (view === mode ? "bg-blue-700 text-white" : "border border-slate-500")}
            onClick={() => setView(mode)}>{mode === "day" ? "Day-wise" : "Month-wise"}</button>)}
        </div>
        {view === "month" && <>
          <label className="text-sm">Monthly period
            <select value={calendar ? "calendar" : "payroll"} className={fieldClass}
              onChange={event => {
                const value = event.target.value === "calendar" ? "calendar" : "payroll";
                setPeriod(value);
                if (value === "calendar" && through < "2026-12-01") selectDay("2026-12-01");
              }}>
              <option value="calendar">Calendar month</option>
              <option value="payroll">Payroll cycle</option>
            </select>
          </label>
          <label className="text-sm">{calendar ? "Month" : "Cycle ending in"}
            <input type="month" value={month} min="2026-12" max={latestMonth}
              className={fieldClass} onChange={event => selectMonth(event.target.value)} />
          </label>
        </>}
        <label className="text-sm">{view === "day" ? "Day" : "Through date"} · Dubai
          <input type="date" value={through} min="2026-11-21" max={today}
            className={fieldClass + " ml-2"} onChange={event => selectDay(event.target.value)} /></label>
      </div>}

    </div>
    {open && <>
      {!allowed && <p className="mt-2 text-sm">Calling target reporting starts on 21 Nov 2026.</p>}
      {allowed && error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}
      {allowed && !current && !error && <p role="status">Loading calling report…</p>}
      {allowed && current && <>
        <p className="mt-2 text-sm text-slate-300">{view === "month" ? dateLabel(current.from) + " – " + dateLabel(current.until) + " · Calls through " : ""}{dateLabel(through)} Dubai</p>
        <p className="mt-1 text-sm text-slate-300">Targets follow each caller’s dates in this desk and HR work schedule. For Achieved, each customer counts once per caller per Dubai day when a verified call has at least 40 seconds of talk time.</p>
        {current.callRecordsAvailable === false && rows.length > 0 && <p className="mt-2 text-sm text-amber-200">
          {desk === "sri_lanka" ? "Awaiting Voiger call reports." : "Dialer reporting setup is pending."}
        </p>}
        {!rows.length && desk && <p className="mt-2 text-sm text-slate-300">No active CRM callers for this report.</p>}
        <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr>{["Agent", ...columns.map(([, label]) => label)].map(label =>
            <th className="p-2" scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} className="border-t border-slate-700">
            <th className="p-2" scope="row">{row.name}</th>
            {columns.map(([key]) =>
              <td key={key} className="p-2 tabular-nums">{valueFor(row, key)}</td>)}
          </tr>)}</tbody>
          {totals && <tfoot><tr className="border-t border-slate-600 font-semibold">
            <th className="p-2" scope="row">Team total</th>
            {columns.map(([key]) =>
              <td key={key} className="p-2 tabular-nums">{valueFor(totals, key)}</td>)}</tr></tfoot>}
        </table></div>
        {current.scheduleFetchedAt && <p className={"mt-2 text-xs " + (current.scheduleStale ? "text-amber-200" : "text-slate-300")}>
          {current.scheduleStale ? "HR schedule refresh delayed. Last synced " : "HR schedule synced "}{dubaiTime(current.scheduleFetchedAt)} Dubai.
        </p>}
        {provisional && <p className="mt-2 text-sm text-amber-200">Dates awaiting an HR schedule use the caller’s full daily quota. Targets update when HR confirms working days and leave.</p>}
      </>}
    </>}
  </section>;
}
