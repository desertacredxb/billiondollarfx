"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { adminSessionRequestTimeout, clearAdminSession, isCrmWorkspace, isSameLoginRenewal, monitorAdminActivity, readAdminCredential, workspaceCredential } from "../../../lib/crmSession";
import { AdminSessionContext } from "../../../lib/adminSession";
import { adminHome, canAccessAdminPath, type AdminSession } from "../../../lib/adminAccess";
import { Toaster } from "react-hot-toast";
import Sidebar from "../../../components/AdminSidebar";
import TopbarMobile from "../../../components/TopbarMobile";

const checkInterval = 5000;
const maxRetryDelay = 20_000;
const recoveryGrace = 30_000;

export default function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [connection, setConnection] = useState<"ready" | "retrying" | "paused">("ready");
  const pathname = usePathname();
  const router = useRouter();
  const checkSession = useRef<(() => void) | null>(null);
  useEffect(() => {
    let active = true;
    const login = readAdminCredential()?.login;
    if (!login) {
      router.replace("/admin-login");
      return;
    }
    function signIn() {
      if (!active) return;
      active = false;
      setSession(null);
      const stored = readAdminCredential();
      if (stored && stored.login !== login) {
        window.location.reload();
        return;
      }
      clearAdminSession();
      router.replace("/admin-login");
    }
    let pending: AbortController | undefined;
    let signedIn = false;
    let interrupted = false;
    let retry: number | undefined;
    let grace: number | undefined;
    let retryDelay = checkInterval;

    function scheduleVerification(delay: number) {
      window.clearTimeout(retry);
      retry = window.setTimeout(verify, delay);
    }

    function reconnect(mustVerify = false) {
      if (!active) return;
      if (interrupted && !mustVerify) return;
      interrupted = true;
      if (mustVerify || !signedIn || !isCrmWorkspace(window.location.pathname)) {
        window.clearTimeout(grace);
        setConnection("paused");
        return;
      }
      setConnection("retrying");
      grace = window.setTimeout(() => { if (active) setConnection("paused"); }, recoveryGrace);
    }

    function retryUnavailable() {
      if (!active) return;
      reconnect();
      scheduleVerification(retryDelay);
      retryDelay = Math.min(retryDelay * 2, maxRetryDelay);
    }

    const monitor = monitorAdminActivity(signIn, () => window.location.reload(), () => {
      if (!active) return;
      reconnect(true);
      scheduleVerification(checkInterval);
    });
    async function verify() {
      if (pending || !active || (signedIn && document.hidden)) return;
      if (monitor.checkExpiry() || !active) return;
      const request = new AbortController();
      pending = request;
      window.clearTimeout(retry);
      const deadline = window.setTimeout(() => request.abort(), adminSessionRequestTimeout);
      let credentialChanged = false;
      try {
        const credential = workspaceCredential(window.location.pathname)?.token;
        if (!credential) return signIn();
        const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE}/api/auth/admin/session`, {
          headers: { Authorization: `Bearer ${credential}` }, cache: "no-store", signal: request.signal,
        });
        if (!active) return;
        credentialChanged = workspaceCredential(window.location.pathname)?.token !== credential;
        if (monitor.checkExpiry() || !active) return;
        if (response.status === 401 || response.status === 403) {
          if (!credentialChanged) signIn();
          return;
        }
        if (!response.ok) {
          if (!credentialChanged) retryUnavailable();
          return;
        }
        const data: AdminSession = await response.json();
        if (!active || monitor.checkExpiry() || readAdminCredential()?.login !== login) return;
        const latest = workspaceCredential(window.location.pathname)?.token;
        credentialChanged = latest !== credential;
        if (credentialChanged && !isSameLoginRenewal(credential, latest, login)) return;
        credentialChanged = false;
        window.clearTimeout(grace);
        retryDelay = checkInterval;
        setConnection("ready");
        setSession(old => old && JSON.stringify(old) === JSON.stringify(data) ? old : data);
        if (data.role === "manager") scheduleVerification(checkInterval);
        signedIn = true;
        if (interrupted) {
          interrupted = false;
          window.dispatchEvent(new Event("crm:session-restored"));
        }
      } catch {
        retryUnavailable();
      } finally {
        window.clearTimeout(deadline);
        pending = undefined;
        if (credentialChanged && active) void verify();
      }
    }
    checkSession.current = () => void verify();
    void verify();
    window.addEventListener("focus", verify);
    window.addEventListener("online", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      active = false; checkSession.current = null; monitor.stop(); pending?.abort();
      window.clearTimeout(retry); window.clearTimeout(grace);
      window.removeEventListener("focus", verify);
      window.removeEventListener("online", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [router]);
  useEffect(() => { checkSession.current?.(); }, [pathname]);
  useEffect(() => {
    if (session && !canAccessAdminPath(session, pathname)) router.replace(adminHome(session));
  }, [session, pathname, router]);
  const retryButton = <button type="button" className="rounded border border-slate-600 px-3 py-2 text-sm" onClick={() => checkSession.current?.()}>Retry connection</button>;
  const paused = connection === "paused" || (connection === "retrying" && !isCrmWorkspace(pathname));
  const sessionScreen = <main className="grid min-h-screen place-items-center bg-black p-6 text-center text-white">
    {connection !== "ready" ? <div className="space-y-3">
      <p role="status">Waiting for BDFX to confirm your session. We’ll retry automatically.</p>
      {retryButton}
    </div> : <p role="status">Checking administrator session…</p>}
  </main>;
  if (!session || !canAccessAdminPath(session, pathname)) return sessionScreen;

  return (
    <AdminSessionContext.Provider value={session}>
      {paused && sessionScreen}
      <div hidden={paused} className={paused ? "hidden" : "flex h-screen bg-[#000000] text-white"}>
      <Toaster position="top-right" />
      {/* Mobile Topbar */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-30">
        <TopbarMobile onToggleSidebar={() => setSidebarOpen(true)} />
      </div>

      {/* Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-40 w-64 transform transition-transform duration-300 bg-[#0b121a] ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        } md:translate-x-0 md:relative md:z-50`}
      >
        <Sidebar onClose={() => setSidebarOpen(false)} />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto pt-16 md:pt-0">
        {connection === "retrying" && !paused && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-900 bg-amber-950 px-4 py-2 text-sm text-amber-100">
          <p role="status">BDFX connection interrupted. Retrying automatically.</p>
          {retryButton}
        </div>}
        <main key={pathname === "/crm" ? "crm" : session.contactRevision || 0} className="p-6 min-h-screen">{children}</main>
      </div>
      </div>
    </AdminSessionContext.Provider>
  );
}
