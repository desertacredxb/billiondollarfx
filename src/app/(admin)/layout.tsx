"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { adminSessionRequestTimeout, clearAdminSession, isSameLoginRenewal, monitorAdminActivity, readAdminCredential, workspaceCredential } from "../../../lib/crmSession";
import { AdminSessionContext } from "../../../lib/adminSession";
import { adminHome, canAccessAdminPath, type AdminSession } from "../../../lib/adminAccess";
import { Toaster } from "react-hot-toast";
import Sidebar from "../../../components/AdminSidebar";
import TopbarMobile from "../../../components/TopbarMobile";

export default function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [visibilityPending, setVisibilityPending] = useState(false);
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
    let poll: number | undefined;
    let retry: number | undefined;
    function reconnect() {
      if (!active) return;
      interrupted = true;
      setVisibilityPending(true);
      if (poll === undefined) {
        window.clearTimeout(retry);
        retry = window.setTimeout(verify, 5000);
      }
    }
    const monitor = monitorAdminActivity(signIn, () => window.location.reload(), reconnect);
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
          if (!credentialChanged) reconnect();
          return;
        }
        const data: AdminSession = await response.json();
        if (!active || monitor.checkExpiry() || readAdminCredential()?.login !== login) return;
        const latest = workspaceCredential(window.location.pathname)?.token;
        credentialChanged = latest !== credential;
        if (credentialChanged && !isSameLoginRenewal(credential, latest, login)) return;
        credentialChanged = false;
        setVisibilityPending(false);
        setSession(old => old && JSON.stringify(old) === JSON.stringify(data) ? old : data);
        if (!signedIn && data.role === "manager") poll = window.setInterval(verify, 5000);
        signedIn = true;
        if (interrupted) {
          interrupted = false;
          window.dispatchEvent(new Event("crm:session-restored"));
        }
      } catch {
        reconnect();
      } finally {
        window.clearTimeout(deadline);
        pending = undefined;
        if (credentialChanged && active) void verify();
      }
    }
    checkSession.current = () => {
      monitor.checkExpiry();
      void verify();
    };
    void verify();
    window.addEventListener("focus", verify);
    window.addEventListener("online", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      active = false; checkSession.current = null; monitor.stop(); pending?.abort();
      window.clearInterval(poll); window.clearTimeout(retry);
      window.removeEventListener("focus", verify);
      window.removeEventListener("online", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [router]);
  useEffect(() => { checkSession.current?.(); }, [pathname]);
  useEffect(() => {
    if (session && !canAccessAdminPath(session, pathname)) router.replace(adminHome(session));
  }, [session, pathname, router]);
  const sessionScreen = <main className="grid min-h-screen place-items-center bg-black p-6 text-center text-white">
    {visibilityPending ? <div className="space-y-3">
      <p role="status">Reconnecting to BDFX… Your session will be checked again automatically.</p>
      <button type="button" className="rounded border border-slate-600 px-3 py-2 text-sm" onClick={() => checkSession.current?.()}>Retry connection</button>
    </div> : <p role="status">Checking administrator session…</p>}
  </main>;
  if (!session || !canAccessAdminPath(session, pathname)) return sessionScreen;

  return (
    <AdminSessionContext.Provider value={session}>
      {visibilityPending && sessionScreen}
      <div hidden={visibilityPending} className={visibilityPending ? "hidden" : "flex h-screen bg-[#000000] text-white"}>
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
        <main key={pathname === "/crm" ? "crm" : session.contactRevision || 0} className="p-6 min-h-screen">{children}</main>
      </div>
      </div>
    </AdminSessionContext.Provider>
  );
}
