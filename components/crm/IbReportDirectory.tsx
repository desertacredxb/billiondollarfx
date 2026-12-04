import { useEffect, useState } from "react";
import AdminIbFunding from "../AdminIbFunding";
import api from "../../lib/apiClient";
import { crmApi, fieldClass } from "../../lib/crm";

export default function IbReportDirectory() {
  const [brokers, setBrokers] = useState<{ id: string; email: string; code: string }[]>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setError(false);
    api.get(crmApi + "/ib-reports", { signal: ctrl.signal }).then(r => { if (!ctrl.signal.aborted) setBrokers(r.data); })
      .catch(() => { if (!ctrl.signal.aborted) setError(true); });
    return () => ctrl.abort();
  }, [revision]);
  return <section className="my-5 space-y-4 rounded border border-slate-700 p-4">
    <h2 className="text-xl font-semibold">All IB reports</h2>
    {error ? <p role="alert">Reports unavailable. <button className="underline" onClick={() => refresh(n => n + 1)}>Retry</button></p> :
      <label>Select an IB<select className={fieldClass} value={selected} onChange={e => setSelected(e.target.value)} disabled={!brokers}>
        <option value="">{brokers ? "Choose an IB" : "Loading…"}</option>{brokers?.map(b => <option key={b.id} value={b.id}>{b.email} · {b.code}</option>)}
      </select></label>}
    {selected && <AdminIbFunding key={selected} scope="directory" ibId={selected} />}
  </section>;
}
