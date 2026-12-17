export const crmSessionKey = "crmSession";
export const adminSessionRequestTimeout = 15_000;
const crmIdleMs = 30 * 60_000;
const renewalInterval = 60_000;
const renewalRetryInterval = 15_000;
export type CrmSession = { token: string; expiresAt: number };
type AdminCredential = CrmSession & { login: string; audience?: string };

function adminCredential(token: string | null): AdminCredential | null {
  if (!token) return null;
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { sub, version, iat, exp, aud } = JSON.parse(atob(payload));
    if (typeof sub !== "string" || ![version, iat, exp].every(Number.isSafeInteger)) return null;
    return { token, expiresAt: exp, login: JSON.stringify([sub, version, iat]), audience: aud };
  } catch { return null; }
}

export function readAdminCredential() {
  return adminCredential(localStorage.getItem("adminToken"));
}

export function saveAdminToken(token: string) {
  const credential = adminCredential(token);
  if (!credential) throw new Error("Invalid administrator sign-in response.");
  localStorage.setItem("adminToken", token);
  const seconds = Math.max(0, credential.expiresAt - Math.floor(Date.now() / 1000));
  document.cookie = `adminToken=${token}; Path=/; Max-Age=${seconds}; SameSite=Strict;${window.location.protocol === "https:" ? " Secure;" : ""}`;
}

export function clearAdminSession() {
  localStorage.removeItem(crmSessionKey);
  localStorage.removeItem("adminToken");
  localStorage.removeItem("adminUser");
  localStorage.removeItem("admin");
  document.cookie = "adminToken=; Path=/; Max-Age=0; SameSite=Strict";
}

export function readCrmSession(): CrmSession | null {
  try {
    const value = JSON.parse(localStorage.getItem(crmSessionKey) || "null");
    return typeof value?.token === "string" && Number.isFinite(value.expiresAt) ? value : null;
  } catch { return null; }
}

export function isCrmWorkspace(pathname: string) {
  return pathname === "/crm" || pathname.startsWith("/crm/");
}

export function workspaceCredential(pathname: string): CrmSession | null {
  return (isCrmWorkspace(pathname) ? readCrmSession() : null) ?? readAdminCredential();
}

export function isSameLoginRenewal(before: string, after: string | undefined, login: string | undefined) {
  if (!login) return false;
  const previous = adminCredential(before);
  const current = adminCredential(after ?? null);
  return previous?.login === login && current?.login === login && previous.audience === current.audience;
}

// Renewal starts with actual workspace input or an answered headset call.
export function monitorAdminActivity(expired: () => void, changedLogin: () => void, recovering: () => void = () => {}) {
  const login = readAdminCredential()?.login;
  let expiryTimer: number, renewalTimer: number, renewAfter = 0, lastInput = 0, sentInput = 0;
  let stopped = false;
  let renewal: AbortController | undefined;

  function checkExpiry() {
    window.clearTimeout(expiryTimer);
    if (stopped) return false;
    const admin = readAdminCredential();
    if (admin && admin.login !== login) {
      stopped = true;
      changedLogin();
      return false;
    }
    const path = window.location.pathname;
    const crm = isCrmWorkspace(path) ? readCrmSession() : null;
    const now = Date.now();
    const expiresAt = ((crm ?? admin)?.expiresAt || 0) * 1000;
    if (admin && expiresAt > now) {
      expiryTimer = window.setTimeout(checkExpiry, expiresAt - now);
      return false;
    }

    // Pending activity must have happened while CRM access was still valid.
    const recoveryUntil = Math.min((admin?.expiresAt || 0) * 1000, lastInput + crmIdleMs);
    if (crm && lastInput > sentInput && lastInput < expiresAt && recoveryUntil > now) {
      expiryTimer = window.setTimeout(checkExpiry, recoveryUntil - now);
      if (!renewal) scheduleRenewal();
      recovering();
      return true;
    }

    stopped = true;
    expired();
    return false;
  }

  async function renew() {
    if (stopped || renewal || lastInput <= sentInput) return;
    const admin = readAdminCredential();
    if (!admin || admin.login !== login) return checkExpiry();
    const now = Date.now();
    const useAdmin = admin.expiresAt * 1000 > now;
    const current = useAdmin ? admin : workspaceCredential(window.location.pathname);
    if (!current || current.expiresAt * 1000 <= now) return checkExpiry();
    const path = useAdmin ? "/api/auth/admin/session/activity" : "/api/crm/session/activity";
    const request = new AbortController();
    renewal = request;
    const deadline = window.setTimeout(() => request.abort(), adminSessionRequestTimeout);
    renewAfter = now + renewalRetryInterval;
    const activity = lastInput;
    try {
      const response = await fetch(process.env.NEXT_PUBLIC_API_BASE + path, {
        method: "POST", headers: { Authorization: "Bearer " + current.token, "Content-Type": "application/json" },
        body: JSON.stringify({ idleSeconds: Math.floor((Date.now() - activity) / 1000) }),
        cache: "no-store", signal: request.signal,
      });
      if (response.status === 401 || response.status === 403) {
        const latest = useAdmin ? readAdminCredential() : readCrmSession();
        if (!stopped && latest?.token === current.token && readAdminCredential()?.login === login) {
          stopped = true;
          expired();
        }
        return;
      }
      if (!response.ok) return;
      const result: CrmSession & { crmSession?: CrmSession } = await response.json();
      const storedAdmin = readAdminCredential();
      if (stopped || !storedAdmin || storedAdmin.login !== login) return;
      if (useAdmin) {
        const next = adminCredential(result.token);
        if (!next || next.login !== login) return;
        if (next.expiresAt > storedAdmin.expiresAt) saveAdminToken(next.token);
      }
      const crm = useAdmin ? result.crmSession : result;
      if (crm && crm.expiresAt > (readCrmSession()?.expiresAt ?? 0)) localStorage.setItem(crmSessionKey, JSON.stringify(crm));
      sentInput = activity;
      renewAfter = now + renewalInterval;
      checkExpiry();
    } catch { /* Retry recent activity while the current session is still valid. */ }
    finally {
      window.clearTimeout(deadline);
      renewal = undefined;
      if (!stopped && lastInput > sentInput) scheduleRenewal();
    }
  }
  function scheduleRenewal() {
    window.clearTimeout(renewalTimer);
    renewalTimer = window.setTimeout(renew, Math.max(0, renewAfter - Date.now()));
  }
  function activity(event: Event) {
    if (event.type !== "crm:answered-call" && (!event.isTrusted || document.hidden)) return;
    if (checkExpiry() || stopped) return;
    lastInput = Date.now();
    if (!renewal) scheduleRenewal();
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
  return {
    checkExpiry,
    stop() {
      stopped = true;
      renewal?.abort();
      window.clearTimeout(expiryTimer);
      window.clearTimeout(renewalTimer);
      for (const name of events) window.removeEventListener(name, activity, true);
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", checkExpiry);
      document.removeEventListener("visibilitychange", checkExpiry);
    },
  };
}
