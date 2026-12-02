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
      // Read the visible page progressively. The provider serializes live balance reads.
      for (const id of clientIds.split(",").filter(Boolean)) {
        if (signal.aborted) return;
        const url = process.env.NEXT_PUBLIC_API_BASE + "/api/mt5/clients/" + encodeURIComponent(id) + "/balances";
        try {
          const { data } = await api.get<{ accounts: Account[] }>(url, { signal, timeout: 15000 });
          let balances: Balance[] = data.accounts.map(account => ({ ...account }));
          publish(id, balances);
          for (const account of data.accounts) {
            if (signal.aborted) return;
            let update: Partial<Balance>;
            try {
              const login = String(account.accountNo);
              const { data: reading } = await api.get<Reading>(url + "/" + encodeURIComponent(login), { signal, timeout: 45000 });
              update = reading.login === login && reading.currency === account.currency && Number.isFinite(reading.balance)
                ? { reading } : { unavailable: true };
            } catch { update = { unavailable: true }; }
            balances = balances.map(row => row.accountNo === account.accountNo ? { ...row, ...update } : row);
            publish(id, balances);
          }
        } catch { publish(id, "unavailable"); }
      }
    }
    void load();
    return () => controller.abort();
  }, [clientIds, revision]);
  return rows;
}

export default function InlineClientBalances({ row }: { row?: Row }) {
  if (!row) return <span className="text-gray-400">Checking…</span>;
  if (row === "unavailable") return <span className="text-amber-200">Balance unavailable</span>;
  if (!row.length) return <span className="text-gray-400">No live MT5 account</span>;
  return <ul className="space-y-2" aria-label="Live MT5 balances">
    {row.map(({ accountNo, currency, reading, unavailable }) => <li key={accountNo}>
      {reading ? <strong className="whitespace-nowrap tabular-nums" title={"Checked " + new Date(reading.checkedAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" }) + " Dubai"}>
        {currency} {formatAmount.format(reading.balance)}
      </strong> : <span className={unavailable ? "text-amber-200" : "text-gray-400"}>{unavailable ? "Balance unavailable" : "Checking…"}</span>}
      <small className="block text-gray-400">#{accountNo}</small>
    </li>)}
  </ul>;
}
