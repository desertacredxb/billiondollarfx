"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../../../../lib/apiClient";
import { useAdminSession } from "../../../../../lib/adminSession";
import { buttonClass, cardClass, crmApi, crmError, fieldClass, secondaryClass } from "../../../../../lib/crm";
import { importBatches } from "../../../../../lib/crmImport";
import { readMondusFile } from "../../../../../lib/mondusImport";

const categories = ["Leads", "Clients", "Brokers", "Broker Leads", "Sub Brokers"];
const number = new Intl.NumberFormat("en-IN");
const endpoint = crmApi + "/mondus-records";
type Original = { _id: string; category: string; name: string; number: string; sourceId: string; platform: string; source: string; joined: string };
type Report = { totals: { _id: { category: string; phone: string }; count: number }[]; records: Original[]; next: string | null };

export default function MondusImportPage() {
  const session = useAdminSession();
  const owner = session?.role === "owner";
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [category, setCategory] = useState("");
  const [after, setAfter] = useState("");
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const uploading = useRef(false);
  const refresh = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    setReading(true);
    api.get<Report>(endpoint, { params: { category, after } }).then(({ data }) => {
      if (active) setReport(data);
    }).catch(reason => { if (active) setError(crmError(reason, "Could not load the original records.")); })
      .finally(() => { if (active) setReading(false); });
    return () => { active = false; };
  }, [after, category, owner, version]);

  async function upload() {
    if (!file || uploading.current) return;
    uploading.current = true;
    setBusy(true);
    setError("");
    setMessage("Reading the export…");
    let saved = 0;
    let newLeads = 0;
    try {
      const rows = await readMondusFile(file);
      if (!rows.length) throw new Error("The export has no records.");
      for (const batch of importBatches(rows)) {
        const { data } = await api.post<{ saved: number; newLeads: number }>(endpoint, { rows: batch });
        saved += data.saved;
        newLeads += data.newLeads;
        setMessage(number.format(saved) + " of " + number.format(rows.length) + " original rows confirmed.");
      }
      setMessage(number.format(saved) + " original rows confirmed. " + number.format(newLeads) + " new Data Bank numbers added in this run.");
    } catch (reason) {
      setMessage(number.format(saved) + " rows confirmed in this run.");
      setError(crmError(reason, reason instanceof Error ? reason.message : "Import interrupted. Retry with the same full export."));
    } finally {
      uploading.current = false;
      setBusy(false);
      setAfter("");
      refresh();
    }
  }

  if (!session) return null;
  if (!owner) return <p className={cardClass}>Owner access required.</p>;
  const total = report?.totals.reduce((sum, item) => sum + item.count, 0);
  const count = (kind: string, status?: string) => number.format(report?.totals
    .filter(item => item._id.category === kind && (!status || item._id.phone === status))
    .reduce((sum, item) => sum + item.count, 0) || 0);
  return <main className="mx-auto max-w-6xl space-y-5 p-4 text-slate-100">
    <Link className="text-sm text-sky-300 underline" href="/crm#crm-import">Back to CRM imports</Link>
    <h1 className="text-2xl font-semibold">MT–T3T original records</h1>
    <section className={cardClass}>
      <p className="mb-3 text-sm">Upload the complete Mondus Data Centre → Database → All export. Each source row is retained. New valid numbers are reserved in the Data Bank for manual distribution.</p>
      <label className="block text-sm">Database export
        <input type="file" accept=".csv,.xlsx" disabled={busy} className={fieldClass + " my-2 block"} onChange={event => setFile(event.target.files?.[0] || null)} />
      </label>
      <button type="button" className={buttonClass} disabled={!file || busy} onClick={upload}>Import records</button>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </section>
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    <section className={cardClass}>
      <h2 className="text-lg font-semibold">Original records{total !== undefined && " · " + number.format(total)}</h2>
      {report && <div className="overflow-x-auto"><table className="my-3 w-full text-left text-sm"><thead><tr>
        {["Category", "Original rows", "Valid phone", "Missing phone", "Invalid phone"].map(value => <th key={value} className="p-2">{value}</th>)}
      </tr></thead><tbody>{categories.map(kind => <tr key={kind} className="border-t border-slate-700">
        {[kind, count(kind), count(kind, "valid"), count(kind, "missing"), count(kind, "invalid")].map((value, i) => <td key={i} className="p-2">{value}</td>)}
      </tr>)}</tbody></table></div>}
      <label className="text-sm">Category <select className={fieldClass} value={category} onChange={event => { setCategory(event.target.value); setAfter(""); }}>
        <option value="">All</option>{categories.map(kind => <option key={kind}>{kind}</option>)}
      </select></label>
      {reading ? <p role="status">Loading records…</p> : report && <div className="overflow-x-auto"><table className="mt-3 w-full text-left text-sm"><thead><tr>
        {["Category", "Name", "Number", "ID", "Platform", "Source", "Added / joined"].map(value => <th key={value} className="p-2">{value}</th>)}
      </tr></thead><tbody>{report.records.map(row => <tr key={row._id} className="border-t border-slate-700">
        {[row.category, row.name, row.number, row.sourceId, row.platform, row.source, row.joined].map((value, i) => <td key={i} className="p-2">{value || "—"}</td>)}
      </tr>)}</tbody></table>{!report.records.length && <p className="py-3">No original records in this view.</p>}</div>}
      <div className="mt-3 flex gap-3">{after && <button className={secondaryClass} onClick={() => setAfter("")}>First page</button>}
        {report?.next && <button className={secondaryClass} disabled={reading} onClick={() => setAfter(report.next || "")}>Next page</button>}</div>
    </section>
  </main>;
}
