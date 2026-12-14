export const managerPermissions = {
  clients: "Clients and KYC",
  partners: "IB partners and commissions",
  finance: "Deposits, payouts and balances",
  crm_data_bank: "View the full team CRM Data Bank",
  crm_lead_data: "Upload CRM leads and distribute them to the team",
  crm_assign: "Assign and reassign CRM leads and registered users",
  ib_approval: "Approve IB applications",
  ib_funding_view: "View all IB funding reports and trading balances",
  client_balances: "View all client trading IDs and balances",
  support: "Support tickets and chat reports",
  enquiries: "Contact enquiries",
  content: "Blog publishing",
  reports: "Business reports",
  website_analytics: "Website Analytics",
  crm: "CRM Agent · assigned leads and own clients",
  crm_view: "CRM View-only · lead lists and team reports",
  crm_staff: "CRM IT Manager · manage agents and 9ance dialers",
  crm_team: "CRM Team Report · call counts and member status",
  crm_sales_team: "CRM Team Sales · targets, deposits, FTDs and incentives",
  crm_sri_lanka_reports: "CRM Sri Lanka · read-only calling and sales reports",
  crm_sri_lanka_assign: "CRM Sri Lanka · assign and transfer leads",
  crm_sri_lanka_lead_data: "CRM Sri Lanka · Data Bank, uploads and distribution",
  portal_approval: "Approve client portal sign-in",
  trading_approval: "Approve client KYC and trading verification",
} as const;
export type AdminPermission = keyof typeof managerPermissions;
export interface AdminSession { contactRevision?: number; email: string; fullName: string; role: "owner" | "manager"; permissions: AdminPermission[] }
const routes: Record<string, AdminPermission | "owner"> = {
  adminDashboard: "reports", "business-report": "reports", users: "clients", bankapproval: "finance", brokers: "partners", tickets: "support", "chat-reports": "support", IB: "partners", "payout-requests": "finance", "all-transactions": "finance", "blog-management": "content", enquiries: "enquiries", "staff-users": "crm_staff", "activity-log": "owner", "email-marketing": "owner", "website-analytics": "website_analytics",
  crm: "crm",
  "portal-approvals": "portal_approval",
  "trading-approvals": "trading_approval",
};
export function canAccessAdminPath(session: AdminSession, path: string) {
  if (session.role === "owner") return true;
  const [, section, page] = path.split(/[?#]/)[0].split("/");
  if (section === "crm" && page === "sri-lanka") return session.permissions.some(permission =>
    permission === "crm_sri_lanka_reports" || permission === "crm_sri_lanka_assign" || permission === "crm_sri_lanka_lead_data");
  if (section === "crm" && page === "indonesia") return false;
  if (section === "IB" && session.permissions.includes("ib_approval")) return true;
  if (section === "users" && session.permissions.includes("client_balances")) return true;
  if (section === "crm" && (session.permissions.includes("crm_view") || session.permissions.includes("crm_team"))) return true;
  const permission = routes[section];
  return !!permission && permission !== "owner" && session.permissions.includes(permission);
}
const leadMenu = [
  { id: "team-data", label: "Team Data Bank", permission: "crm_data_bank" },
  { id: "crm-import", label: "Upload leads", permission: "crm_lead_data" },
  { id: "bulk-assign", label: "Bulk assign leads", permission: "crm_lead_data" },
] as const;

export function crmDataLinks(session: AdminSession | null) {
  return leadMenu.filter(item => session?.role === "owner" ||
    (session?.role === "manager" && session.permissions.includes("crm") && session.permissions.includes(item.permission)));
}

export function adminHome(session: AdminSession) {
  if (session.role === "owner") return "/adminDashboard";
  if (crmDataLinks(session).length) return "/crm";
  return Object.keys(routes).map(path => `/${path}`).find(path => canAccessAdminPath(session, path)) ||
    (canAccessAdminPath(session, "/crm/sri-lanka") ? "/crm/sri-lanka" : "/admin-login");
}
