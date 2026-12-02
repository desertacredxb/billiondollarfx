import { OUTCOME_LABELS, type DataBankSummary } from "../../lib/crm";

type Outcome = keyof typeof OUTCOME_LABELS;
type RemarkList = `outcome_${Outcome}` | "without_remark" | "registrations";
const number = new Intl.NumberFormat("en-GB");

export default function DataBankRemarks({ stock, onOpen }: {
  stock?: DataBankSummary | null;
  onOpen?: (list: RemarkList) => void;
}) {
  function item(list: RemarkList, label: string, count?: number) {
    const value = <><span>{label}</span><strong className="tabular-nums text-slate-100">{typeof count === "number" ? number.format(count) : "—"}</strong></>;
    const style = "flex w-full items-center justify-between gap-3 rounded-lg border border-slate-700 px-3 py-2 text-left text-sm";
    return onOpen && typeof count === "number"
      ? <button key={list} type="button" className={style + " text-amber-200 hover:border-amber-400 focus-visible:outline-amber-400"} onClick={() => onOpen(list)}>{value}</button>
      : <div key={list} className={style}>{value}</div>;
  }
  return <section aria-labelledby="data-bank-remarks" className="mt-4 border-t border-slate-700 pt-4">
    <h3 id="data-bank-remarks" className="font-semibold">Leads by latest remark</h3>
    <p className="mt-1 text-sm text-slate-400">Each lead counts once, under its most recent saved call outcome.</p>
    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {(Object.keys(OUTCOME_LABELS) as Outcome[]).map(outcome =>
        item(`outcome_${outcome}`, OUTCOME_LABELS[outcome], stock?.remarks?.[outcome]))}
      {item("without_remark", "No remark yet", stock?.withoutRemark)}
    </div>
    <div className="mt-3 max-w-sm">
      {item("registrations", "Registered on BDFX website", stock?.websiteRegistrations)}
    </div>
  </section>;
}
