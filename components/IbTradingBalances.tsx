"use client";

import { useEffect, useState } from "react";
import api from "../lib/apiClient";

export type BalanceScope = "admin" | "staff" | "portal" | "directory";
type Client = { id: string; accounts: (string | number)[] };
type Balances = Record<string, number | null>;
const paths: Record<BalanceScope, string> = { directory: "/api/crm/ib-reports", admin: "/api/mt5/clients", staff: "/api/crm/ib-clients", portal: "/api/ib/connections" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function useIbBalances(clients: Client[], scope: BalanceScope, revision = 0, ibId = "") {
  const keys = JSON.stringify(clients.flatMap(c => c.accounts.map(login => [c.id, String(login)])));
  const [result, setResult] = useState<{ keys: string; scope: BalanceScope; ibId: string; revision: number; balances: Balances }>();
  useEffect(() => {
    const controller = new AbortController();
    const pairs: [string, string][] = JSON.parse(keys);
    async function load() {
      const balances: Balances = {};
      for (const [id, login] of pairs) {
        if (controller.signal.aborted) return;
        let balance = null;
        try {
          const { data } = await api.get(process.env.NEXT_PUBLIC_API_BASE + paths[scope] + (scope === "directory" ? "/" + encodeURIComponent(ibId) + "/clients" : "") + "/" + encodeURIComponent(id) + "/balances/" + encodeURIComponent(login),
            { signal: controller.signal, timeout: 45000 });
          if (data.login === login && data.currency === "USD" && Number.isFinite(data.balance)) balance = data.balance;
        } catch { /* Unavailable readings can be retried on refresh. */ }
        if (controller.signal.aborted) return;
        balances[id + "/" + login] = balance;
        setResult({ keys, scope, ibId, revision, balances: { ...balances } });
      }
    }
    void load();
    return () => controller.abort();
  }, [keys, scope, revision, ibId]);
  return result?.keys === keys && result.scope === scope && result.ibId === ibId && result.revision === revision ? result.balances : {};
}

export function AccountBalances({ id, accounts, balances }: Client & { balances: Balances }) {
  if (!accounts.length) return <>—</>;
  return <ul className="space-y-1 whitespace-nowrap tabular-nums">{accounts.map(login => {
    const amount = balances[id + "/" + login];
    return <li key={login} aria-label={"Balance for " + login}>{amount === undefined ? "Checking…" : amount === null ? "Unavailable" : usd.format(amount)}</li>;
  })}</ul>;
}
