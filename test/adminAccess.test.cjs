const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const Module = require("node:module");
const source = ts.transpileModule(readFileSync(require.resolve("../lib/adminAccess.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const compiled = new Module("adminAccessTest"); compiled._compile(source, "adminAccessTest.js");
const { adminHome, canAccessAdminPath, crmDataLinks } = compiled.exports;

test("manager navigation opens an allowed section and hides owner-only controls", () => {
  const manager = { role: "manager", permissions: ["support", "enquiries"] };
  assert.equal(adminHome(manager), "/tickets");
  assert.equal(canAccessAdminPath(manager, "/tickets"), true);
  assert.equal(canAccessAdminPath(manager, "/chat-reports"), true);
  assert.equal(canAccessAdminPath({ role: "manager", permissions: ["finance"] }, "/chat-reports"), false);
  assert.equal(canAccessAdminPath(manager, "/enquiries"), true);
  for (const path of ["/users", "/payout-requests", "/staff-users", "/activity-log", "/email-marketing", "/website-analytics", "/adminDashboard"]) assert.equal(canAccessAdminPath(manager, path), false);
});

test("owners retain staff/history access while managers only receive their selected operational sections", () => {
  const owner = { role: "owner", permissions: [] };
  assert.equal(adminHome(owner), "/adminDashboard");
  assert.equal(canAccessAdminPath(owner, "/staff-users"), true);
  assert.equal(canAccessAdminPath(owner, "/activity-log"), true);
  assert.equal(canAccessAdminPath(owner, "/website-analytics"), true);
  assert.equal(canAccessAdminPath({ role: "manager", permissions: ["reports"] }, "/website-analytics"), false);
  const marketing = { role: "manager", permissions: ["website_analytics"] };
  assert.equal(adminHome(marketing), "/website-analytics");
  assert.equal(canAccessAdminPath(marketing, "/website-analytics"), true);
  for (const path of ["/staff-users", "/business-report", "/users", "/payout-requests", "/email-marketing"]) assert.equal(canAccessAdminPath(marketing, path), false);
  assert.equal(canAccessAdminPath({ role: "manager", permissions: ["content"] }, "/blog-management/add"), true);
});

test("KYC approval is a separate manager permission", () => {
  const reviewer = { role: "manager", permissions: ["trading_approval"] };
  assert.equal(adminHome(reviewer), "/trading-approvals");
  assert.equal(canAccessAdminPath(reviewer, "/trading-approvals"), true);
  for (const path of ["/users", "/payout-requests", "/staff-users"]) assert.equal(canAccessAdminPath(reviewer, path), false);
  assert.equal(canAccessAdminPath({ role: "manager", permissions: ["crm", "clients"] }, "/trading-approvals"), false);
});

test("portal approval can be delegated independently from KYC, client lists and finance", () => {
  const session = { role: "manager", permissions: ["portal_approval"] };
  assert.equal(adminHome(session), "/portal-approvals");
  assert.equal(canAccessAdminPath(session, "/portal-approvals"), true);
  for (const path of ["/users", "/trading-approvals", "/staff-users", "/payout-requests"]) {
    assert.equal(canAccessAdminPath(session, path), false);
  }
  assert.equal(canAccessAdminPath({ role: "manager", permissions: ["clients", "trading_approval"] }, "/portal-approvals"), false);
});

test("lead managers land in CRM and see the shortcuts allowed by their saved permissions", () => {
  const manager = { role: "manager", permissions: ["reports", "clients", "crm", "crm_data_bank", "crm_lead_data"] };
  assert.equal(adminHome(manager), "/crm");
  const links = session => crmDataLinks(session).map(item => item.id);
  assert.deepEqual(links(manager), ["team-data", "crm-import", "bulk-assign"]);
  assert.deepEqual(links({ ...manager, permissions: ["crm", "crm_data_bank"] }), ["team-data"]);
  assert.deepEqual(links({ ...manager, permissions: ["crm", "crm_lead_data"] }), ["crm-import", "bulk-assign"]);
  assert.deepEqual(links({ ...manager, permissions: ["crm", "crm_assign"] }), []);
  assert.deepEqual(links({ ...manager, permissions: ["crm_lead_data"] }), []);
  assert.deepEqual(links({ role: "owner", permissions: [] }), links(manager));
  assert.equal(adminHome({ ...manager, permissions: ["reports", "crm"] }), "/adminDashboard");
});

test("delegated Sri Lanka permissions open that country view", () => {
  for (const permission of ["crm_sri_lanka_reports", "crm_sri_lanka_assign", "crm_sri_lanka_lead_data"]) {
    const viewer = { role: "manager", permissions: [permission] };
    assert.equal(canAccessAdminPath(viewer, "/crm/sri-lanka"), true);
    assert.equal(adminHome(viewer), "/crm/sri-lanka");
    for (const path of ["/crm", "/crm/indonesia", "/staff-users", "/bankapproval"]) assert.equal(canAccessAdminPath(viewer, path), false);
  }
  assert.equal(canAccessAdminPath({ role: "manager", permissions: ["crm", "crm_team", "crm_sales_team"] }, "/crm/sri-lanka"), false);
  const dual = { role: "manager", permissions: ["crm", "crm_lead_data", "crm_sri_lanka_lead_data", "crm_sri_lanka_assign"] };
  assert.equal(canAccessAdminPath(dual, "/crm"), true);
  assert.equal(canAccessAdminPath(dual, "/crm/sri-lanka"), true);
  assert.equal(canAccessAdminPath(dual, "/crm/indonesia"), false);
  assert.equal(canAccessAdminPath(dual, "/staff-users"), false);
  assert.equal(canAccessAdminPath({ role: "owner", permissions: [] }, "/crm/sri-lanka"), true);
});

test("CRM IT managers land on the team directory and cannot open owner or finance sections", () => {
  const session = { role: "manager", permissions: ["crm_staff", "crm_team"] };
  assert.equal(adminHome(session), "/staff-users");
  assert.equal(canAccessAdminPath(session, "/crm"), true);
  for (const path of ["/activity-log", "/users", "/bankapproval", "/payout-requests"]) {
    assert.equal(canAccessAdminPath(session, path), false);
  }
});
