"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import api from "../../../../../lib/apiClient";
import { useAdminSession } from "../../../../../lib/adminSession";
import { buttonClass, cardClass, crmApi, crmError, secondaryClass } from "../../../../../lib/crm";
import IndiaRemoval from "../../../../../components/crm/IndiaRemoval";
import { createIndiaExport, sendToMondus, type ExportFile, type IndiaLead } from "../../../../../lib/indiaExport";

const number = new Intl.NumberFormat("en-IN");
type Batch = { rows: IndiaLead[]; next: string | null; total?: number };
type Result = ReturnType<ReturnType<typeof createIndiaExport>["result"]>;

function save(file: ExportFile) {
  const url = URL.createObjectURL(new Blob(file.parts, { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function IndiaExportPage() {
  const session = useAdminSession();
  const [result, setResult] = useState<Result | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function prepare() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setResult(null);
    setSaved(new Set());
    setMessage("Reading Indian leads…");
    try {
      const builder = createIndiaExport();
      let after: string | undefined;
      let total = 0;
      do {
        const { data }: { data: Batch } = await api.post<Batch>(crmApi + "/india-export", after ? { after } : {}, { signal: controller.signal, timeout: 60_000 });
        builder.add(data.rows);
        total = data.total ?? total;
        after = data.next ?? undefined;
        setMessage(number.format(builder.result().backup.rows) + " of " + number.format(total) + " leads read.");
      } while (after);
      setResult(builder.result());
      setMessage("");
    } catch (reason) {
      if (controller.signal.aborted) return;
      setMessage("");
      setError(crmError(reason, "The export stopped before it finished. No file was made. Please try again."));
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  function send() {
    if (!result) return;
    setMessage(sendToMondus(window.opener, result.mondus)
      ? "Sent. Go back to the Mondus tab to add the leads."
      : "The Mondus tab is closed. Open this page again from Mondus: Data Centre, Lists & tools, Import from BDFX.");
  }

  function download(file: ExportFile) {
    save(file);
    setSaved(names => new Set(names).add(file.name));
  }

  if (!session) return null;
  if (session.role !== "owner") return <p className={cardClass}>Owner access required.</p>;
  return <main className="mx-auto max-w-6xl space-y-5 p-4 text-slate-100">
    <Link className="text-sm text-sky-300 underline" href="/crm#crm-import">Back to CRM imports</Link>
    <h1 className="text-2xl font-semibold">Export India leads</h1>
    <section className={cardClass}>
      <p className="mb-3 text-sm">Makes one backup of every +91 lead, and Mondus Data Centre import files of up to 10,000 leads each. This step changes and removes nothing. Leads marked Do not call back, registered clients, opened accounts and malformed numbers are kept in the backup only.</p>
      <button type="button" className={buttonClass} disabled={busy} onClick={prepare}>{busy ? "Preparing…" : "Prepare files"}</button>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </section>
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    {result && (result.backup.rows === 0 ? <p className={cardClass}>There are no +91 leads.</p> : <section className={cardClass}>
      <h2 className="text-lg font-semibold">{number.format(result.backup.rows)} leads · {number.format(result.moving)} for Mondus · {number.format(result.held)} kept back</h2>
      <p className="my-3 text-sm">These files contain customer phone numbers. Keep this page open until every file is downloaded.</p>
      {result.mondus.length > 0 && typeof window !== "undefined" && window.opener && <button type="button" className={buttonClass + " mb-4"} onClick={send}>Send to Mondus</button>}
      <ul className="flex flex-wrap gap-3">{[result.backup, ...result.mondus].map(file => <li key={file.name}>
        <button type="button" className={secondaryClass} onClick={() => download(file)}>{saved.has(file.name) ? "✓ " : ""}{file.name} · {number.format(file.rows)}</button>
      </li>)}</ul>
    </section>)}
    <IndiaRemoval />
  </main>;
}
