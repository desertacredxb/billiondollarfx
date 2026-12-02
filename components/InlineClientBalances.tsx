"use client";

import { useEffect, useState } from "react";
import api from "../lib/apiClient";

type Account = { accountNo: number; currency: string };
type Reading = { login: string; currency: string; balance: number; checkedAt: string };
type Balance = Account & { reading?: Reading; unavailable?: boolean };
type Row = Balance[] | "unavailable";
type Rows = Record<string, Row>;
const formatAmount = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 8 });

export function useInlineClientBalances(clientIds: string, revision: number) {
  const [rows, setRows] = useState<Rows>({});
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setRows({});
    const publish = (id: string, row: Row) => {
      if (!signal.aborted) setRows(previous => ({ ...previous, [id]: row }));
    };
    async function load() {
      const lists = clientIds.split(",").filter(Boolean).map(async id => {
        const url = process.env.NEXT_PUBLIC_API_BASE + "/api/mt5/clients/" + encodeURIComponent(id) + "/balances";
        try {
          const { data } = await api.get<{ accounts: Account[] }>(url, { signal, timeout: 15000 });
          const balances: Balance[] = data.accounts.map(account => ({ ...account }));
          publish(id, balances);
          return { id, url, balances };
        } catch {
          publish(id, "unavailable");
          return null;
        }
      });
      // List registrations independently of the provider's serial live balance reads.
      for (const list of lists) {
        const group = await list;
        if (signal.aborted) return;
        if (!group) continue;
        let balances = group.balances;
        for (const account of group.balances) {
          if (signal.aborted) return;
          if (account.currency !== "USD") continue;
          let update: Partial<Balance>;
          try {
            const login = String(account.accountNo);
            const { data: reading } = await api.get<Reading>(group.url + "/" + encodeURIComponent(login), { signal, timeout: 45000 });
            update = reading.login === login && reading.currency === "USD" && Number.isFinite(reading.balance)
              ? { reading } : { unavailable: true };
          } catch { update = { unavailable: true }; }
          balances = balances.map(row => row.accountNo === account.accountNo ? { ...row, ...update } : row);
          publish(group.id, balances);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [clientIds, revision]);
  return rows;
}

export default function InlineClientBalances({ row }: { row?: Row }) {
  const cell = "px-4 py-3 whitespace-nowrap tabular-nums";
  if (!row || row === "unavailable" || row.length === 0) {
    const status = !row ? "Checking…" : row === "unavailable" ? "Unavailable" : "Pending";
    return <>
      <td className={cell}>{status}</td>
      <td className={cell}>{status === "Pending" ? "—" : status}</td>
    </>;
  }
  return <>
    <td className={cell}><ul aria-label="Trading IDs" className="space-y-1">
      {row.map(account => <li key={account.accountNo}>{account.accountNo}</li>)}
    </ul></td>
    <td className={cell}><ul aria-label="USD balances" className="space-y-1">
      {row.map(({ accountNo, currency, reading, unavailable }) => <li key={accountNo}>
        {reading ? <strong title={"Checked " + new Date(reading.checkedAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" }) + " Dubai"}>
          USD {formatAmount.format(reading.balance)}
        </strong> : currency !== "USD" || unavailable ? <span className="text-amber-200">Unavailable</span>
          : <span className="text-gray-400">Checking…</span>}
      </li>)}
    </ul></td>
  </>;
}
