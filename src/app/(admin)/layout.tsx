"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { clearAdminSession, monitorAdminActivity, readAdminCredential, workspaceCredential } from "../../../lib/crmSession";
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
    const monitor = monitorAdminActivity(signIn, () => window.location.reload());
    const controller = new AbortController();
    let busy = false;
    let signedIn = false;
    let timer: number | undefined;
    async function verify() {
      if (busy || !active || (signedIn && document.hidden)) return;
      busy = true;
      let credentialChanged = false;
      try {
        const credential = workspaceCredential(window.location.pathname)?.token;
        if (!credential) return signIn();
        const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE}/api/auth/admin/session`, {
          headers: { Authorization: `Bearer ${credential}` }, cache: "no-store", signal: controller.signal,
        });
        credentialChanged = workspaceCredential(window.location.pathname)?.token !== credential;
        if (credentialChanged) return;
        if (response.status === 401 || response.status === 403) {
          signIn();
          return;
        }
        if (!response.ok) throw new Error("Unable to check contact access");
        const data: AdminSession = await response.json();
        if (!active) return;
        setVisibilityPending(false);
        setSession(old => old && JSON.stringify(old) === JSON.stringify(data) ? old : data);
        if (!signedIn && data.role === "manager") timer = window.setInterval(verify, 5000);
        signedIn = true;
      } catch {
        if (active) {
          setVisibilityPending(true);
          if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; void verify(); }, 5000);
        }
      } finally {
        busy = false;
        if (credentialChanged && active) void verify();
      }
    }
    checkSession.current = () => {
      monitor.checkExpiry();
      void verify();
    };
    void verify();
    window.addEventListener("focus", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      active = false; checkSession.current = null; monitor.stop(); controller.abort(); window.clearInterval(timer);
      window.removeEventListener("focus", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [router]);
  useEffect(() => { checkSession.current?.(); }, [pathname]);
  useEffect(() => {
    if (session && !canAccessAdminPath(session, pathname)) router.replace(adminHome(session));
  }, [session, pathname, router]);
  if (!session || !canAccessAdminPath(session, pathname)) return <main className="min-h-screen bg-black text-white grid place-items-center" role="status">{visibilityPending ? "Reconnecting to BDFX…" : "Checking administrator session…"}</main>;

  return (
    <AdminSessionContext.Provider value={session}>
      {visibilityPending && <div role="status" className="p-6 text-white">Reconnecting to BDFX…</div>}
      <div className={visibilityPending ? "hidden" : "flex h-screen bg-[#000000] text-white"}>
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
