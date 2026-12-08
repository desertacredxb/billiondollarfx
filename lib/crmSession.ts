export const crmSessionKey = "crmSession";
export type CrmSession = { token: string; expiresAt: number };

export function readCrmSession(): CrmSession | null {
  try {
    const value = JSON.parse(localStorage.getItem(crmSessionKey) || "null");
    return typeof value?.token === "string" && Number.isFinite(value.expiresAt) ? value : null;
  } catch { return null; }
}

// Only verified user input and an answered headset call call this renewal endpoint.
// Session checks, polling, reloads and focusing another tab never renew it.
export function monitorCrmSession(expired: () => void) {
  const login = localStorage.getItem("adminToken");
  let expiryTimer: number, renewalTimer: number, lastSent = 0, lastInput = 0, sentInput = 0;
  let stopped = false, inFlight = false;
  const controller = new AbortController();

  function checkExpiry() {
    window.clearTimeout(expiryTimer);
    if (stopped) return;
    const session = readCrmSession();
    const remaining = (session?.expiresAt || 0) * 1000 - Date.now();
    if (!session || remaining <= 0 || localStorage.getItem("adminToken") !== login) {
      expired();
      return;
    }
    expiryTimer = window.setTimeout(checkExpiry, remaining);
  }

  async function renew() {
    if (stopped || inFlight || lastInput <= sentInput) return;
    const current = readCrmSession();
    if (!current || localStorage.getItem("adminToken") !== login || current.expiresAt * 1000 <= Date.now()) return checkExpiry();
    inFlight = true;
    lastSent = Date.now();
    const activity = lastInput;
    try {
      const response = await fetch(process.env.NEXT_PUBLIC_API_BASE + "/api/crm/session/activity", {
        method: "POST", headers: { Authorization: "Bearer " + current.token, "Content-Type": "application/json" },
        body: JSON.stringify({ idleSeconds: Math.floor((Date.now() - activity) / 1000) }),
        cache: "no-store", signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        if (!stopped && readCrmSession()?.token === current.token) expired();
        return;
      }
      if (!response.ok) return;
      const result: CrmSession = await response.json();
      const stored = readCrmSession();
      if (stopped || !stored || localStorage.getItem("adminToken") !== login) return;
      if (result.expiresAt > stored.expiresAt) localStorage.setItem(crmSessionKey, JSON.stringify(result));
      sentInput = activity;
      checkExpiry();
    } catch { /* Retry recent activity while the current session is still valid. */ }
    finally {
      inFlight = false;
      if (!stopped && lastInput > sentInput) scheduleRenewal();
    }
  }
  function scheduleRenewal() {
    window.clearTimeout(renewalTimer);
    renewalTimer = window.setTimeout(renew, Math.max(0, lastSent + 15000 - Date.now()));
  }
  function activity(event: Event) {
    if (event.type !== "crm:answered-call" && (!event.isTrusted || document.hidden)) return;
    lastInput = Date.now();
    if (!inFlight) scheduleRenewal();
  }
  function storage(event: StorageEvent) {
    if (event.key === crmSessionKey || event.key === "adminToken" || event.key === null) checkExpiry();
  }
  const events = ["pointerdown", "keydown", "input", "wheel", "touchmove", "crm:answered-call"];
  for (const name of events) window.addEventListener(name, activity, { capture: true, passive: true });
  window.addEventListener("storage", storage);
  window.addEventListener("focus", checkExpiry);
  document.addEventListener("visibilitychange", checkExpiry);
  checkExpiry();
  return () => {
    stopped = true;
    controller.abort();
    window.clearTimeout(expiryTimer);
    window.clearTimeout(renewalTimer);
    for (const name of events) window.removeEventListener(name, activity, true);
    window.removeEventListener("storage", storage);
    window.removeEventListener("focus", checkExpiry);
    document.removeEventListener("visibilitychange", checkExpiry);
  };
}
