"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import api from "../../lib/apiClient";
import { canAccessAdminPath, type AdminSession } from "../../lib/adminAccess";
import { cardClass, countryDesks, crmApi, crmError, secondaryClass, type CountryDesk, type CrmDesk } from "../../lib/crm";

const desks: { key: CrmDesk; title: string; href: string }[] = [
  { key: "india", title: "CRM India", href: "/crm" },
  ...(Object.keys(countryDesks) as CountryDesk[]).map(key => ({
    key, title: "CRM " + countryDesks[key].name, href: "/crm/" + countryDesks[key].slug,
  })),
];
const number = new Intl.NumberFormat("en-GB");
type Stock = { desk: CrmDesk; total: number; available: number };

export function CrmDeskNav({ current, session }: { current: CrmDesk; session: AdminSession | null }) {
  const allowed = desks.filter(desk => session && canAccessAdminPath(session, desk.href));
  if (allowed.length < 2) return null;
  return <nav aria-label="Country CRM" className="flex flex-wrap gap-2">
    {allowed.map(({ key, title, href }) => <Link key={key} href={href} aria-current={key === current ? "page" : undefined}
      className={secondaryClass + (key === current ? " border-[#d6b659] text-[#e8cc80]" : "")}>{title}</Link>)}
  </nav>;
}

export function TeamDataBanks({ version }: { version: number }) {
  const [stock, setStock] = useState<Stock[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api.get<Stock[]>(crmApi + "/data-banks", { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setStock(data);
      setError("");
    }).catch(reason => {
      if (!controller.signal.aborted) setError(crmError(reason, "Could not refresh the country data banks."));
    });
    return () => controller.abort();
  }, [version]);

  return <>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      {desks.map(({ key, title, href }) => {
        const current = stock.find(item => item.desk === key);
        return <Link key={key} href={href + "#team-data"} className={cardClass + " block hover:border-[#d6b659]"}>
          <p className="font-semibold">{title}</p>
          <p className="mt-1 text-sm text-slate-300">Total leads <strong className="tabular-nums">{current ? number.format(current.total) : "—"}</strong></p>
          <p className="text-sm text-slate-300">Available to assign <strong className="tabular-nums">{current ? number.format(current.available) : "—"}</strong></p>
        </Link>;
      })}
    </div>
    {error && <p role="status" className="mt-2 text-sm text-amber-200">{error}</p>}
  </>;
}
