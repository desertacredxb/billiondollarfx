"use client";

import { useEffect, useState } from "react";
import api from "../../lib/apiClient";
import { cardClass, crmApi, crmError, dubaiDate, fieldClass } from "../../lib/crm";

type CallRow = { id: string; name: string; connected: number; unique: number; monthlyTarget: number | null; pending: number | null; shortToDate: number | null };
type CallPeriod = { from: string; through: string; until: string; scheduleAvailable: boolean; rows: CallRow[] };
const number = new Intl.NumberFormat("en-GB");
const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateLabel = (day: string) => dates.format(new Date(day + "T00:00:00Z"));
const display = (value: number | null) => value === null ? "—" : number.format(value);

function endingMonth(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + Number(date >= 21), 1)).toISOString().slice(0, 7);
}

export default function CallingPeriod({ day, team, version }: { day: string; team: boolean; version: number }) {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState("");
  const today = dubaiDate();
  const reportDay = day > today ? today : day;
  const month = selected || endingMonth(reportDay);
  const cutoff = selected ? today : reportDay;
  const through = month + "-20" < cutoff ? month + "-20" : cutoff;
  const [report, setReport] = useState<CallPeriod | null>(null);
  const [error, setError] = useState("");
  const allowed = month >= "2026-12" && month <= endingMonth(today);
  useEffect(() => { setSelected(""); }, [day]);
  useEffect(() => {
    if (!open || !allowed) return;
    const controller = new AbortController();
    setError("");
    api.get<CallPeriod>(crmApi + "/calling-period", { params: { through }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setReport(data); })
      .catch(err => { if (!controller.signal.aborted) setError(crmError(err, "Could not refresh the monthly calling report.")); });
    return () => controller.abort();
  }, [allowed, open, through, version]);
  const current = report?.through === through ? report : null;
  const rows = current?.rows || [];
  const scheduled = rows.filter(row => row.monthlyTarget != null);
  const total = (key: "connected" | "unique") => rows.reduce((sum, row) => sum + row[key], 0);
  const subtotal = (key: "monthlyTarget" | "pending" | "shortToDate") =>
    scheduled.length ? scheduled.reduce((sum, row) => sum + (row[key] ?? 0), 0) : null;
  return <section id="monthly-calling" className={cardClass} aria-label="Monthly calling report">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className="text-lg font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {team ? "Team monthly calling report" : "My monthly calling report"} {open ? "▴" : "▾"}
      </button>
      {open && <label className="text-sm">Cycle ending in
        <input type="month" value={month} min="2026-12" max={endingMonth(today)}
          className={fieldClass + " ml-2"} onChange={event => setSelected(event.target.value)} /></label>}
    </div>
    {open && <>
      {!allowed && <p className="mt-2 text-sm">Monthly reporting starts on 21 Nov 2026.</p>}
      {allowed && error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}
      {allowed && !current && !error && <p role="status">Loading monthly calling report…</p>}
      {allowed && current && <>
        <p className="mt-2 text-sm text-slate-300">{dateLabel(current.from)} – {dateLabel(current.until)} · Calls through {dateLabel(through)} Dubai</p>
        <p className="mt-1 text-sm text-slate-300">Target is 90 unique pickups per scheduled working day. Each customer counts once per caller per day.</p>
        <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr>{["Agent", "Connected calls", "Unique pickups", "Monthly target", "Pending this cycle", "Short through report date"].map(label =>
            <th className="p-2" scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} className="border-t border-slate-700">
            <th className="p-2" scope="row">{row.name}</th>
            {[row.connected, row.unique, row.monthlyTarget, row.pending, row.shortToDate].map((value, i) =>
              <td key={i} className="p-2 tabular-nums">{display(value)}</td>)}
          </tr>)}</tbody>
          {team && rows.length > 0 && <tfoot><tr className="border-t border-slate-600 font-semibold">
            <th className="p-2" scope="row">Team total</th>
            {[total("connected"), total("unique"), subtotal("monthlyTarget"), subtotal("pending"), subtotal("shortToDate")].map((value, i) =>
              <td key={i} className="p-2 tabular-nums">{display(value)}</td>)}</tr></tfoot>}
        </table></div>
        {!current.scheduleAvailable ? <p role="status" className="mt-2 text-sm text-amber-200">HR schedules could not be refreshed. Targets and pending counts will appear when schedules are available.</p> :
          scheduled.length < rows.length && <p className="mt-2 text-sm text-amber-200">— means HR schedule pending. {team && `Target and pending totals cover ${scheduled.length} of ${rows.length} accounts.`}</p>}
      </>}
    </>}
  </section>;
}
