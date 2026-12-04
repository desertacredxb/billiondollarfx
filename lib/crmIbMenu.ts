import { useSyncExternalStore } from "react";

export const ibMenu = [
  { id: "ib-dashboard", label: "Dashboard" },
  { id: "ib-clients", label: "Referred clients" },
  { id: "ib-referral-link", label: "Referral link" },
  { id: "ib-commission", label: "Commission & transfers" },
] as const;
export type IbSection = typeof ibMenu[number]["id"];

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

export function ibSectionFor(hash: string): IbSection | null {
  return ibMenu.find(item => "#" + item.id === hash)?.id ?? null;
}

export function useCrmHash() {
  return useSyncExternalStore(subscribe, () => window.location.hash, () => "");
}
