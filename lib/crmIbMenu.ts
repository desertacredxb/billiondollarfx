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

function currentSection(): IbSection | null {
  return ibMenu.find(item => "#" + item.id === window.location.hash)?.id ?? null;
}

export function useCrmIbSection() {
  return useSyncExternalStore(subscribe, currentSection, () => null);
}
