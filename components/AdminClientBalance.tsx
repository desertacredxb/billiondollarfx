"use client";

import { useEffect, useState } from "react";
import api from "../lib/apiClient";

type Account = { accountNo: number; currency: string };
type Reading = { login: string; currency: string; balance: number; checkedAt: string };

export default function AdminClientBalance({ clientId }: { clientId: string }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [login, select] = useState("");
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState("");
  const [reload, refresh] = useState(0);
  const base = process.env.NEXT_PUBLIC_API_BASE + "/api/mt5/clients/" + encodeURIComponent(clientId) + "/balances";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        if (!accounts) {
          const { data } = await api.get<{ accounts: Account[] }>(base, { signal: controller.signal });
          if (controller.signal.aborted) return;
          setAccounts(data.accounts);
          select(data.accounts.length ? String(data.accounts[0].accountNo) : "");
        } else if (login) {
          const { data } = await api.get<Reading>(base + "/" + encodeURIComponent(login), { signal: controller.signal });
          if (!controller.signal.aborted) setReading(data);
        }
      } catch {
        if (!controller.signal.aborted) setError(accounts ? "Live MT5 balance unavailable." : "Account list unavailable.");
      }
    }
    void load();
    return () => controller.abort();
  }, [accounts, base, login, reload]);

  return <section className="space-y-2 rounded-lg border border-gray-700 p-3" aria-label="Live MT5 balance">
    <div className="flex flex-wrap items-center gap-3">
      <strong>Live MT5 balance</strong>
      {!!accounts?.length && <label>Account <select className="rounded bg-gray-800 p-1" value={login}
        onChange={event => { setError(""); setReading(null); select(event.target.value); }}>
        {accounts.map(account => <option value={account.accountNo} key={account.accountNo}>{account.accountNo} · {account.currency}</option>)}
      </select></label>}
      {(reading || error) && <button type="button" className="text-amber-200 underline" onClick={() => {
        setError(""); setReading(null); refresh(value => value + 1);
      }}>Refresh balance</button>}
    </div>
    <div aria-live="polite">{error || (accounts?.length === 0 ? "No live MT5 account linked." :
      reading && reading.login === login ? <><strong className="tabular-nums">{reading.currency} {reading.balance.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 8 })}</strong>
        <span className="ml-2 text-xs text-gray-400">Checked {new Date(reading.checkedAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" })} Dubai</span></> : "Checking MT5…")}</div>
  </section>;
}
