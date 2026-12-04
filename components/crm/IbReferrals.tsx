import { useEffect, useState } from "react";
import { ibMenu, type IbSection } from "../../lib/crmIbMenu";
import { AccountBalances, useIbBalances } from "../IbTradingBalances";
import AdminIbFunding from "../AdminIbFunding";
import CrmIbCommission from "./CrmIbCommission";
import api from "../../lib/apiClient";
import { crmApi, crmError, dubaiTime, fieldClass, secondaryClass } from "../../lib/crm";

type Activity = { deposits: number; creditedUsd: number; unpricedDeposits: number; withdrawals: number; paid: Record<string, number> };
const amount = new Intl.NumberFormat("en", { maximumFractionDigits: 8 });
function paidText(paid: Activity["paid"]) {
  return Object.entries(paid).sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => currency + " " + amount.format(value)).join(" · ") || "—";
}
type Referral = { id: string; name: string; phone: string; email: string; registeredAt: string; verified: boolean; isKycVerified?: boolean; tradingAccounts?: number[]; agentName: string; activity?: Activity };
type ReferralPage = { rows: Referral[]; total: number; limit: number; linkedAgents: number; ownDashboard?: boolean; showTradingBalances?: boolean; referralCode?: string; myReferralCode?: string; activity?: Activity & { day: string; newRegistrations: number } };

export default function IbReferrals({ agent, search, owner, team, day, version, section }: {
  agent: string; search: string; owner: boolean; team: boolean; day: string; version: number; section?: IbSection;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReferralPage | null>(null);
  const [code, setCode] = useState("");
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState("");
  const [saveError, setSaveError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api.get<ReferralPage>(crmApi + "/leads", { params: { view: "ib_clients", agent, search, page, day }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const last = Math.max(1, Math.ceil(data.total / data.limit));
        if (page > last) { setPage(last); return; }
        setData(data);
      }).catch(e => { if (!controller.signal.aborted) setError(crmError(e, "IB referrals could not load.")); });
    return () => controller.abort();
  }, [agent, search, page, day, version, reload]);
  async function link() {
    setSaving(true);
    setSaveError("");
    try {
      await api.patch(crmApi + "/team/" + agent + "/ib", { code: code.trim() });
      setCode("");
      setReload(current => current + 1);
    } catch (e) { setSaveError(crmError(e, "The IB could not be linked.")); }
    finally { setSaving(false); }
  }
  const dashboard = section === "ib-dashboard";
  const clients = !section || section === "ib-clients";
  const [balanceRevision, refreshBalances] = useState(0);
  const balances = useIbBalances(clients && data?.showTradingBalances ? data.rows.map(c => ({ id: c.id, accounts: c.tradingAccounts || [] })) : [], owner ? "admin" : "staff", balanceRevision);
  const showWallet = !section || dashboard || section === "ib-commission";
  const showLink = !section || section === "ib-referral-link";
  const referralCode = data?.myReferralCode || (owner && agent && section ? data?.referralCode : "");
  const referralUrl = referralCode ? "https://www.billiondollarfx.com/register?ref=" + encodeURIComponent(referralCode) : "";
  const activity = data?.activity;
  const heading = section ? ibMenu.find(item => item.id === section)?.label : (data?.ownDashboard ? "My IB dashboard" : "IB referrals");
  return <section aria-label="IB referrals" className="my-5 rounded-lg border border-slate-700 p-4 sm:p-6">
    <h2 className="text-xl font-semibold">{heading}{clients && !error && data && <span className="ml-2 text-sm font-normal text-slate-300">{data.total} {search ? "matching" : "referred"} {data.total === 1 ? "client" : "clients"}</span>}</h2>
    {!error && dashboard && data && data.linkedAgents > 0 && <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <IbMetric label="Referred clients" value={amount.format(data.total)} />
      {activity && <>
        <IbMetric label="New verified registrations" value={amount.format(activity.newRegistrations)} />
        <IbMetric label="Deposits credited" value={"USD " + amount.format(activity.creditedUsd)} detail={activity.deposits + " deposit orders"} />
        <IbMetric label="Completed withdrawals" value={paidText(activity.paid)} detail={activity.withdrawals + " withdrawals"} />
      </>}
    </dl>}
    {!error && dashboard && !team && data?.showTradingBalances && <AdminIbFunding scope="staff" />}
    {!error && showLink && referralUrl && <div className="my-4">
      <label className="block text-sm">Referral link<input readOnly className={fieldClass + " mt-1"} value={referralUrl} /></label>
      <button type="button" className={secondaryClass + " mt-2"} onClick={async () => {
        try { await navigator.clipboard.writeText(referralUrl); setCopyState("Copied"); }
        catch { setCopyState("Select and copy the referral link above."); }
      }}>Copy referral link</button>{copyState && <span role="status" className="ml-2 text-sm">{copyState}</span>}
    </div>}
    {!error && data && data.linkedAgents > 0 && owner && !agent && (section === "ib-referral-link" || section === "ib-commission") &&
      <p className="mt-3 text-sm text-slate-300">Select a staff agent to see their {section === "ib-commission" ? "commission access" : "referral link"}.</p>}
    {!error && showWallet && !!data?.linkedAgents && (!team || (owner && agent)) &&
      <CrmIbCommission key={agent} owner={owner} agent={agent} version={version + reload} summaryOnly={dashboard} />}
    {!error && activity && !!data?.linkedAgents && (!section || dashboard) && <div className="my-3">
      {!dashboard && <><h3 className="font-medium">IB activity · {activity.day} Dubai</h3>
        <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <span>New verified registrations <strong>{activity.newRegistrations}</strong></span>
          <span>Deposit orders <strong>{activity.deposits}</strong> · credited USD <strong>{amount.format(activity.creditedUsd)}</strong></span>
          <span>Completed withdrawals <strong>{activity.withdrawals}</strong> · <strong>{paidText(activity.paid)}</strong></span>
        </div></>}
      <p className="mt-2 text-xs text-slate-400">Activity for {activity.day} Dubai. Payments are grouped by request date.</p>
      {activity.unpricedDeposits > 0 && <p className="text-xs text-amber-300">{activity.unpricedDeposits} successful deposit orders have no recorded USD credit.</p>}
    </div>}
    {owner && agent && data && (!section || section === "ib-referral-link") && <form className="my-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void link(); }}>
      <label className="text-sm">IB referral code{data.referralCode && <span className="ml-2 text-slate-400">Current: {data.referralCode}</span>}
        <input maxLength={100} className={fieldClass} value={code} onChange={e => setCode(e.target.value)} /></label>
      <button className={secondaryClass} disabled={saving || !code.trim()}>{saving ? "Saving…" : "Link IB"}</button>
      {saveError && <p role="alert">{saveError}</p>}
    </form>}
    {error ? <p role="alert">{error}</p> : !data ? <p role="status">Loading IB referrals…</p> :
      !data.linkedAgents ? <p className="mt-2 text-sm text-slate-300">No approved IB linked{agent || !team ? " to this agent" : " to the team"}.</p> :
      !clients ? null : !data.rows.length ? <p className="mt-2 text-sm text-slate-300">{search ? "No IB referrals match this search." : "No clients registered under the linked IB accounts yet."}</p> :
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-slate-300"><tr>
        <th className="p-2">Client</th><th className="p-2">Contact</th>{team && <th className="p-2">Referring agent</th>}
        <th className="p-2">Registered · Dubai</th><th className="p-2">Registration</th>
        {data.ownDashboard && <th className="p-2">KYC status</th>}{data.showTradingBalances && <><th className="p-2">Trading ID</th><th className="p-2">Balance (USD)<button type="button" className="block text-xs text-amber-200 underline" onClick={() => refreshBalances(v => v + 1)}>Refresh balances</button></th></>}
        <th className="p-2">Deposits · USD credit</th><th className="p-2">Completed withdrawals</th>
      </tr></thead><tbody>{data.rows.map(row => <tr key={row.id} className="border-t border-slate-700">
        <th scope="row" className="p-2">{row.name}</th><td className="p-2">{row.phone}<div>{row.email}</div></td>
        {team && <td className="p-2">{row.agentName}</td>}<td className="p-2">{dubaiTime(row.registeredAt)}</td>
        <td className="p-2">{row.verified ? "Verified" : "Pending verification"}</td>
        {data.ownDashboard && <td className="p-2">{row.isKycVerified ? "Verified" : "Pending"}</td>}{data.showTradingBalances && <><td className="p-2">{row.tradingAccounts?.length ? <ul className="space-y-1">{row.tradingAccounts.map(n => <li key={n}>{n}</li>)}</ul> : "Pending"}</td><td className="p-2"><AccountBalances id={row.id} accounts={row.tradingAccounts || []} balances={balances} /></td></>}
        <td className="p-2">{row.activity ? row.activity.deposits + " · USD " + amount.format(row.activity.creditedUsd) : "—"}</td>
        <td className="p-2">{row.activity ? row.activity.withdrawals + " · " + paidText(row.activity.paid) : "—"}</td>
      </tr>)}</tbody></table></div>}
    {clients && !error && data && data.total > data.limit && <nav aria-label="IB referral pages" className="mt-3 flex items-center gap-2">
      <button type="button" className={secondaryClass} disabled={page <= 1} onClick={() => { setData(null); setPage(page - 1); }}>Previous</button>
      <span>Page {page} of {Math.ceil(data.total / data.limit)}</span>
      <button type="button" className={secondaryClass} disabled={page * data.limit >= data.total} onClick={() => { setData(null); setPage(page + 1); }}>Next</button>
    </nav>}
  </section>;
}

function IbMetric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="rounded-lg border border-slate-700 bg-[#101827] p-4">
    <dt className="text-sm text-slate-300">{label}</dt>
    <dd className="mt-2 text-2xl font-semibold tabular-nums">{value}</dd>
    {detail && <dd className="mt-1 text-xs text-slate-400">{detail}</dd>}
  </div>;
}
