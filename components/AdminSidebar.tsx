"use client";

import { crmSessionKey } from "../lib/crmSession";
import { useAdminSession } from "../lib/adminSession";
import { ibMenu, ibSectionFor, useCrmHash } from "../lib/crmIbMenu";
import { canAccessAdminPath, crmDataLinks } from "../lib/adminAccess";
import { useEffect, useState } from "react";
import axios from "../lib/apiClient";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  LogOut,
  X,
  MessageSquare,
  UserSquare2,
  CreditCard,
  Briefcase,
  Landmark,
  Wallet,
  Newspaper,
  BarChart3,
} from "lucide-react";
import clsx from "clsx";
import Image from "next/image";
import logo from "../assets/bdfx.gif";

export default function AdminSidebar({ onClose }: { onClose?: () => void }) {
  const session = useAdminSession();
  const hash = useCrmHash();
  const ibSection = ibSectionFor(hash);
  const dataLinks = crmDataLinks(session);
  const router = useRouter();
  const pathname = usePathname();
  const [payoutCount, setPayoutCount] = useState<number>(0);
  const [bankApprovalCount, setBankApprovalCount] = useState<number>(0);
  const [ibCount, setIbCount] = useState<number>(0);
  const [kycCount, setKycCount] = useState<number>(0);
  const [ticketCount, setTicketCount] = useState<number>(0);

  useEffect(() => {
    const fetchCounts = async () => {
      try {
        const { data } = await axios.get(`${process.env.NEXT_PUBLIC_API_BASE}/api/operations/overview`);
        setPayoutCount(data.queues.pendingPayouts);
        setBankApprovalCount(data.queues.pendingBank);
        setIbCount(data.queues.pendingIb);
        setKycCount(data.queues.pendingKyc);
        setTicketCount(data.queues.openTickets);
      } catch (err) {
        console.error("Failed to fetch counts:", err);
      }
    };

    fetchCounts();
  }, []);

  const [checkoutError, setCheckoutError] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const isCaller = session?.role === "manager" && session.permissions.includes("crm");
  const handleSignOut = async () => {
    if (checkingOut) return;
    if (isCaller) {
      setCheckingOut(true);
      try { await axios.post(process.env.NEXT_PUBLIC_API_BASE + "/api/crm/check-out", {}, { timeout: 8000 }); }
      catch (err) {
        if (!axios.isAxiosError(err) || err.response?.status !== 401) {
          setCheckoutError("Check-out could not be confirmed. Retry when connected.");
          setCheckingOut(false);
          return;
        }
      }
    }
    localStorage.removeItem(crmSessionKey);
    localStorage.removeItem("adminToken");
    localStorage.removeItem("admin");
    localStorage.removeItem("adminUser");
    document.cookie = "adminToken=; Path=/; Max-Age=0; SameSite=Strict";
    router.push("/admin-login");
  };

  return (
    <aside className="h-full w-64 bg-[#0b121a] text-white flex flex-col border-r border-gray-700">
      {/* Header (Logo + Mobile Close Button) */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-gray-800 md:hidden">
        <Image src={logo} alt="Admin Logo" width={140} className="h-auto" />
        {onClose && (
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition"
          >
            <X size={22} />
          </button>
        )}
      </div>

      {/* Desktop-only Logo */}
      <div className="hidden md:flex justify-center items-center px-4 py-4 border-b border-gray-800">
        <Image src={logo} alt="Admin Logo" width={160} className="h-auto" />
      </div>

      <div className="px-4 py-3 text-xs text-slate-400 break-words"><p className="font-semibold text-slate-200">{session?.fullName}</p><p>{session?.email}</p><p className="mt-1 capitalize">{session?.role}</p></div>
      {/* Navigation */}
      <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
        {dataLinks.length > 0 && <Section title="CRM data management">
          <nav aria-label="CRM data management" className="space-y-1">
            {dataLinks.map(({ id, label }) => {
              const active = pathname === "/crm" && hash === "#" + id;
              return <a key={id} href={"/crm#" + id} onClick={onClose} aria-current={active ? "location" : undefined}
                className={clsx("block rounded-md px-4 py-2 text-sm font-medium", active ? "bg-[#1e293b] text-[var(--primary)]" : "text-white/80 hover:bg-[#1e293b]")}>{label}</a>;
            })}
          </nav>
        </Section>}
        <Section title="Navigation">
          <NavLink
            href="/adminDashboard"
            label="Dashboard"
            icon={LayoutDashboard}
            pathname={pathname}
          />
          <NavLink
            href="/users"
            label="Users"
            icon={Users}
            pathname={pathname}
            count={kycCount}
          />
          <NavLink
            href="/brokers"
            label="Brokers"
            icon={Briefcase}
            pathname={pathname}
          />
          {pathname === "/crm" && ibSection ? <a href="#calling" onClick={onClose} className="flex items-center gap-3 rounded-md px-4 py-2 text-sm hover:bg-[#1e293b]"><Briefcase size={18} />CRM</a> :
            <NavLink href="/crm" label="CRM" icon={Briefcase} pathname={pathname} />}
          <NavLink href="/trading-approvals" label="KYC approvals" icon={Users} pathname={pathname} />
          <NavLink href="/portal-approvals" label="Portal approvals" icon={Users} pathname={pathname} />
          <NavLink href="/enquiries" label="Enquiries" icon={MessageSquare} pathname={pathname} />
          <NavLink href="/chat-reports" label="Chat Reports" icon={MessageSquare} pathname={pathname} />
          <NavLink
            href="/tickets"
            label="Support Ticket"
            icon={MessageSquare}
            pathname={pathname}
            count={ticketCount} // ✅ add this line
          />

          <NavLink
            href="/IB"
            label="IB"
            icon={UserSquare2}
            pathname={pathname}
            count={ibCount}
          />
          <NavLink
            href="/all-transactions"
            label="Transactions"
            icon={CreditCard}
            pathname={pathname}
          />
          <NavLink
            href="/bankapproval"
            label="Bank Approval"
            icon={Landmark}
            pathname={pathname}
            count={bankApprovalCount}
          />
          <NavLink
            href="/payout-requests"
            label="Payout Requests"
            icon={Wallet}
            pathname={pathname}
            count={payoutCount} // ✅ Pass badge count
          />
          <NavLink
            href="/blog-management"
            label="Blogs Management"
            icon={Newspaper}
            pathname={pathname}
          />
        </Section>

        {(isCaller || session?.role === "owner") && <Section title={isCaller ? "My IB" : "Team IB"}>
          <nav aria-label="IB menu" className="space-y-1">
            {ibMenu.map(({ id, label }) => {
              const active = pathname === "/crm" && ibSection === id;
              return <a key={id} href={"/crm#" + id} onClick={onClose} aria-current={active ? "page" : undefined}
                className={clsx("block rounded-md px-4 py-2 text-sm font-medium", active ? "bg-[#1e293b] text-[var(--primary)]" : "text-white/80 hover:bg-[#1e293b]")}>{label}</a>;
            })}
          </nav>
        </Section>}
        <Section title="Administration">
          <NavLink href="/email-marketing" label="Email Marketing" icon={MessageSquare} pathname={pathname} />
          <NavLink href="/website-analytics" label="Website Analytics" icon={BarChart3} pathname={pathname} />
          <NavLink href="/business-report" label="Business Report" icon={LayoutDashboard} pathname={pathname} />
          <NavLink href="/staff-users" label={session?.role === "owner" ? "Staff Users" : "CRM Team"} icon={Users} pathname={pathname} />
          <NavLink href="/activity-log" label="Activity History" icon={Briefcase} pathname={pathname} />
        </Section>
        <Section title="Account">
          <button
            disabled={checkingOut} onClick={handleSignOut}
            className="flex items-center gap-3 px-4 py-2 rounded-md text-sm font-medium hover:bg-[#1e293b] text-white/80 w-full cursor-pointer"
          >
            <LogOut size={18} />
            {isCaller ? "Check out & sign out" : "Sign Out"}
          </button>
          {checkoutError && <p role="alert" className="px-4 text-sm text-red-300">{checkoutError}</p>}
        </Section>
      </div>
    </aside>
  );
}

// --- Reusable Section ---
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <p className="text-xs uppercase text-gray-400 mb-2 tracking-wide">
        {title}
      </p>
      {children}
    </div>
  );
}

// --- Reusable NavLink ---
function NavLink({
  href,
  label,
  icon: Icon,
  pathname,
  count,
}: {
  href: string;
  label: string;
  icon: React.ElementType;
  pathname: string;
  count?: number;
}) {
  const session = useAdminSession();
  if (session && !canAccessAdminPath(session, href)) return null;
  // Also highlight on nested routes (e.g. /blog-management/add)
  const isActive = pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      className={clsx(
        "flex items-center justify-between px-4 py-2 rounded-md text-sm font-medium transition-all",
        isActive
          ? "bg-[#1e293b] text-[var(--primary)]"
          : "hover:bg-[#1e293b] text-white/80"
      )}
    >
      <div className="flex items-center gap-3">
        <Icon size={18} />
        {label}
      </div>

      {typeof count === "number" && count > 0 && (
        <span className="bg-red-600 text-white text-xs px-2 py-0.5 rounded-full">
          {count}
        </span>
      )}
    </Link>
  );
}
