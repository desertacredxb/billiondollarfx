const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const Module = require("node:module");
const { dirname } = require("node:path");
const test = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(path, imports) {
  const filename = require.resolve(path);
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(dirname(filename));
  const requireModule = compiled.require.bind(compiled);
  compiled.require = name => Object.hasOwn(imports, name) ? imports[name] : requireModule(name);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } });
  compiled._compile(outputText, filename);
  return compiled.exports;
}

function find(tree, predicate) {
  if (Array.isArray(tree)) return tree.map(node => find(node, predicate)).find(Boolean);
  if (!tree?.props) return;
  if (predicate(tree)) return tree;
  if ([calling.CallingProgress, calling.TeamCallingReport].includes(tree.type)) return find(tree.type(tree.props), predicate);
  return find(tree.props.children, predicate);
}

const { isAxiosError } = require("axios");
const api = { get() {}, post() {}, isAxiosError };
const crm = load("../lib/crm.ts", { "./apiClient": api });
const calling = load("../components/crm/CallingProgress.tsx", { "../../lib/crm": crm, "./AgentDialerForm": () => null });
const financials = load("../components/ClientFinancials.tsx", { "../lib/apiClient": api });
const MobileEditor = load("../components/crm/MobileEditor.tsx", { "../../lib/crm": crm }).default;
const LeadDetails = load("../components/crm/LeadDetails.tsx", { "../../lib/crm": crm, "../../lib/apiClient": api, "./WorkChat": () => null,
  "./MobileEditor": MobileEditor, "../ClientFinancials": financials }).default;
const SalesTargets = () => null;
const VoigerPhone = () => null;
const lead = { id: "lead-1", leadId: "BDFX-test", name: "Fixture", phone: "+12025550101", status: "new", source: "COMEXFOREX" };

test("CRM sign-in gives a retry message for an outage and preserves credential errors", async () => {
  let cursor = 0;
  let requests = 0;
  const states = [];
  let fetch = async () => { throw new TypeError("Failed to fetch"); };
  const Login = load("../src/app/admin-login/page.tsx", {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in states)) states[index] = initial;
        return [states[index], value => { states[index] = value; }];
      },
    },
    "../../../lib/crmSession": {},
    "../../../lib/adminAccess": {},
    "../../../lib/apiClient": { authenticatedFetch: async () => { requests += 1; return fetch(); } },
    "next/navigation": { useRouter: () => ({ replace: () => assert.fail("do not sign in on a failed request") }) },
    "next/link": () => null,
  }).default;
  const render = () => { cursor = 0; return Login(); };
  const submit = () => render().props.children.props.onSubmit({ preventDefault() {} });
  await submit();
  assert.match(renderToStaticMarkup(render()), /BDFX sign-in is temporarily unavailable/);
  assert.doesNotMatch(renderToStaticMarkup(render()), /Failed to fetch/);
  fetch = async () => ({ status: 502, json: async () => assert.fail("a gateway error need not contain JSON") });
  await submit();
  assert.match(renderToStaticMarkup(render()), /sign-in is temporarily unavailable/);
  fetch = async () => ({ status: 401, ok: false, json: async () => ({ message: "Invalid administrator email or password." }) });
  await submit();
  assert.match(renderToStaticMarkup(render()), /Invalid administrator email or password/);
  assert.equal(requests, 3);
});

test("CRM recovers in place from transient session errors and pauses after sustained loss of verification", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const route = "/crm";
  const priorWindow = global.window, priorDocument = global.document;
  const handlers = new Map();
  const restored = [];
  global.window = {
    location: { pathname: route }, setTimeout, clearTimeout,
    addEventListener: (name, handler) => handlers.set(name, handler),
    removeEventListener: name => handlers.delete(name),
    dispatchEvent: event => restored.push(event.type),
  };
  global.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  t.after(() => { global.window = priorWindow; global.document = priorDocument; });
  let attempts = 0;
  let token = "fixture";
  const staff = { role: "manager", email: "staff@example.invalid", permissions: ["crm"] };
  t.mock.method(global, "fetch", async (_url, { signal }) => {
    if (++attempts === 1) return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    if ([2, 4, 6, 7, 8].includes(attempts)) return { status: 503, ok: false };
    if ([3, 5, 9].includes(attempts)) {
      if (attempts === 5) token = "renewed";
      return { status: 200, ok: true, json: async () => staff };
    }
    return { status: 401, ok: false };
  });
  const state = [];
  let cursor, install, recoverExpired, cleared = 0;
  const navigations = [];
  const Layout = load("../src/app/(admin)/layout.tsx", {
    react: {
      useState(initial) {
        const key = cursor++;
        if (!(key in state)) state[key] = initial;
        return [state[key], value => { state[key] = typeof value === "function" ? value(state[key]) : value; }];
      },
      useRef: () => ({ current: null }),
      useEffect(effect) { install ??= effect; },
    },
    "next/navigation": { usePathname: () => route, useRouter: () => ({ replace: path => navigations.push(path) }) },
    "../../../lib/crmSession": {
      adminSessionRequestTimeout: 15_000, clearAdminSession() { cleared += 1; },
      isCrmWorkspace: pathname => pathname === route,
      readAdminCredential: () => ({ login: "test", token }), workspaceCredential: () => ({ token }),
      isSameLoginRenewal: (before, after, login) => before === "fixture" && after === "renewed" && login === "test",
      monitorAdminActivity(_signIn, _reload, recovering) {
        recoverExpired = recovering;
        return { checkExpiry() {}, stop() {} };
      },
    },
    "../../../lib/adminSession": { AdminSessionContext: React.createContext(null) },
    "../../../lib/adminAccess": { canAccessAdminPath: session => session.permissions.includes("crm") },
    "react-hot-toast": { Toaster: () => null },
    "../../../components/AdminSidebar": () => null,
    "../../../components/TopbarMobile": () => null,
  }).default;
  const view = () => { cursor = 0; return renderToStaticMarkup(Layout({ children: "Authorized CRM" })); };
  const display = async (delay = 0) => {
    if (delay) t.mock.timers.tick(delay);
    await new Promise(setImmediate);
    return view();
  };
  assert.doesNotMatch(view(), /Authorized CRM/);
  const cleanup = install();
  try {
    assert.match(await display(15_000), /Waiting for BDFX to confirm your session/);
    await display(5000);
    assert.equal(attempts, 2);
    assert.equal(cleared, 0);
    assert.doesNotMatch(view(), /Authorized CRM/);
    assert.match(await display(10_000), /Authorized CRM/);
    const interrupted = await display(5000);
    assert.match(interrupted, /BDFX connection interrupted/);
    assert.match(interrupted, /Authorized CRM/);
    assert.doesNotMatch(interrupted, /hidden=""|Waiting for BDFX to confirm your session/);
    assert.equal(cleared, 0);
    assert.doesNotMatch(await display(5000), /Retry connection|hidden=""/);
    assert.deepEqual(restored, ["crm:session-restored", "crm:session-restored"]);
    assert.equal(attempts, 5);

    await display(5000);
    await display(5000);
    await display(10_000);
    assert.doesNotMatch(await display(14_999), /hidden=""/);
    const paused = await display(1);
    assert.match(paused, /Waiting for BDFX to confirm your session/);
    assert.match(paused, /<div hidden="" class="hidden">[\s\S]*?Authorized CRM/);
    assert.equal(attempts, 8);
    assert.equal(cleared, 0);
    handlers.get("online")();
    assert.doesNotMatch(await display(), /Retry connection|hidden=""/);
    assert.equal(attempts, 9);
    recoverExpired();
    assert.match(view(), /<div hidden="" class="hidden">[\s\S]*?Authorized CRM/);

    handlers.get("focus")();
    assert.doesNotMatch(await display(), /Authorized CRM/);
    assert.equal(cleared, 1);
    assert.deepEqual(navigations, ["/admin-login"]);
  } finally { cleanup(); }
});

test("agent work queue offers email editing and explicit outcomes before advancing", () => {
  const view = props => renderToStaticMarkup(React.createElement(LeadDetails, {
    lead, owner: false, mode: "unconfigured", onClose() {}, onChange() {}, onSaved() {}, ...props,
  }));
  assert.match(view({ allowNext: true }), /Add email/);
  assert.match(view({ allowNext: true }), /disabled=""[^>]*>Save &amp; open next lead/);
  assert.match(view({ lead: { ...lead, email: "contact@example.test" } }), /Edit email/);
  assert.doesNotMatch(view({ readOnly: true }), /Add email|Edit email|Save outcome/);
});

test("lead assignment includes a new desk agent whose dialer setup is pending", () => {
  const view = renderToStaticMarkup(React.createElement(LeadDetails, {
    lead: { ...lead, assignedTo: "current" }, owner: true, startAssignment: true, onClose() {}, onChange() {}, onSaved() {},
    agents: [{ id: "current", name: "Current agent", dialerMapped: true }, { id: "new", name: "New agent", dialerMapped: false }],
  }));
  assert.match(view, /<option value="new">New agent<\/option>/);
  assert.doesNotMatch(view, /<option value="current">/);
});

test("private CRM leads offer Add mobile for blanks and reserve corrections for owners", () => {
  const view = (phone, props = {}) => renderToStaticMarkup(React.createElement(LeadDetails, {
    lead: { ...lead, phone }, owner: false, privateContacts: true, browserDial() {}, onClose() {}, onChange() {}, onSaved() {}, ...props,
  }));
  assert.match(view(""), /Add mobile/);
  assert.doesNotMatch(view(""), /Call from CRM/);
  assert.match(view("XXXXX50101"), /Call from CRM/);
  assert.doesNotMatch(view("XXXXX50101"), /Add mobile|Correct mobile|wa\.me/);
  assert.doesNotMatch(view("", { readOnly: true }), /Add mobile/);
  assert.match(view(lead.phone, { owner: true }), /Correct mobile/);
});

test("saving a new mobile clears the transient input and keeps it out of the collapsed editor", async () => {
  const input = { value: "+12025550101" };
  const ref = { current: input };
  const state = [];
  let cursor = 0;
  const Editor = load("../components/crm/MobileEditor.tsx", { "../../lib/crm": crm, react: {
    useRef() { return ref; },
    useState(initial) {
      const key = cursor++;
      if (!(key in state)) state[key] = initial;
      return [state[key], value => { state[key] = value; }];
    },
  } }).default;
  const sent = [];
  const render = () => { cursor = 0; return Editor({ onSave: async phone => { sent.push(phone); } }); };
  render().props.onClick();
  render().props.onSubmit({ preventDefault() {} });
  await new Promise(setImmediate);
  assert.deepEqual(sent, ["+12025550101"]);
  assert.equal(input.value, "");
  assert.doesNotMatch(renderToStaticMarkup(render()), /12025550101/);
});

function bulkAssignmentHarness(requests) {
  const state = [], refs = [];
  let stateIndex, refIndex, loadOptions;
  const component = load("../components/crm/LeadDistribution.tsx", {
    react: {
      useState(initial) {
        const key = stateIndex++;
        if (!(key in state)) state[key] = initial;
        return [state[key], value => { state[key] = typeof value === "function" ? value(state[key]) : value; }];
      },
      useRef(initial) { return refs[refIndex++] ??= { current: initial }; },
      useEffect(effect) { loadOptions = effect; },
    },
    "../../lib/apiClient": { ...requests, isAxiosError },
    "../../lib/crm": crm,
  }).default;
  const view = (version = 0) => { stateIndex = refIndex = 0; return component({ version, onSave() {} }); };
  return { view, loadOptions: () => loadOptions() };
}

test("bulk assignment enables 9,000 leads for nine agents", async () => {
  const agents = Array.from({ length: 9 }, (_, index) => ({ id: `agent-${index + 1}`, name: `Agent ${index + 1}` }));
  const posts = [];
  const { view, loadOptions } = bulkAssignmentHarness({
    async get() { return { data: { sources: [{ _id: "Fixture", count: 10_000 }], agents, limits: { perAgent: 1000, total: 20_000 } } }; },
    async post(url, payload) { posts.push({ url, payload }); return { data: { assigned: 9000, counts: Array(9).fill(1000) } }; },
  });
  view();
  loadOptions();
  await new Promise(setImmediate);
  const initial = view();
  find(initial, node => node.type === "select").props.onChange({ target: { value: "Fixture" } });
  for (const agent of agents) {
    const label = find(initial, node => node.type === "label" && node.props.children.at(-1) === agent.name);
    find(label, node => node.type === "input").props.onChange({ target: { checked: true } });
  }
  const quantity = tree => find(tree, node => node.type === "input" && node.props.type === "number");
  quantity(view()).props.onChange({ target: { value: "9000" } });
  const ready = view();
  assert.equal(quantity(ready).props.max, 9000);
  assert.equal(find(ready, node => node.type === "button").props.disabled, false);
  assert.match(renderToStaticMarkup(ready), /Agent 9 1000/);
  find(ready, node => node.type === "form").props.onSubmit({ preventDefault() {} });
  await new Promise(setImmediate);
  assert.equal(posts.length, 1);
  assert.ok(posts[0].url.endsWith("/distributions"));
  assert.equal(posts[0].payload.quantity, 9000);
  assert.deepEqual(posts[0].payload.agents, agents.map(agent => agent.id));
  quantity(view()).props.onChange({ target: { value: "9001" } });
  assert.equal(find(view(), node => node.type === "button").props.disabled, true);
});

test("bulk assignment restores its options after a failed load without submitting any leads", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requestCount = 0;
  const { view, loadOptions } = bulkAssignmentHarness({
    async get(_url, config) {
      assert.equal(config.timeout, 30_000);
      if (++requestCount <= 2) throw Object.assign(new Error("Unavailable"), { isAxiosError: true, response: { status: 503 } });
      return { data: { sources: [{ _id: "Fixture", count: 900 }], agents: [{ id: "agent-1", name: "Fixture agent" }] } };
    },
    async post() { assert.fail("Reloading options must not send assignments"); },
  });
  const assignButton = tree => find(tree, node => node.type === "button" && node.props.children === "Assign leads");
  assert.match(renderToStaticMarkup(view()), /Loading lead sources and agents/);
  t.after(loadOptions());
  await new Promise(setImmediate);
  assert.match(renderToStaticMarkup(view()), /Retrying automatically/);
  assert.equal(assignButton(view()).props.disabled, true);
  find(view(), node => node.type === "form").props.onSubmit({ preventDefault() {} });
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(requestCount, 2);
  t.mock.timers.tick(9999);
  assert.equal(requestCount, 2);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(requestCount, 3);
  const recovered = view();
  assert.doesNotMatch(renderToStaticMarkup(recovered), /Retrying automatically/);
  assert.match(renderToStaticMarkup(recovered), /Fixture · 900/);
  find(recovered, node => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } });
  assert.equal(assignButton(view()).props.disabled, false);
  assert.equal(assignButton(view(1)).props.disabled, true);
});

test("lead CSV accepts the Email ID heading", async () => {
  const { readCrmFile } = load("../lib/crmImport.ts", {});
  const data = await readCrmFile({ name: "contacts.csv", text: async () => "Phone,Email ID\n+12025550101,contact@example.test" });
  assert.equal(data.leads[0].email, "contact@example.test");
});

test("the live report advances at Dubai midnight while a selected historical date stays open", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-10T19:59:59Z") });
  const oldWindow = global.window, oldDocument = global.document;
  let tick, install, cursor;
  const state = [];
  global.window = { setInterval(fn) { tick = fn; }, clearInterval() {} };
  global.document = { addEventListener() {}, removeEventListener() {} };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  const { useDubaiCallingDate } = load("../lib/useDubaiCallingDate.ts", { "./crm": crm, react: {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], value => { state[index] = value; }];
    },
    useEffect(effect) { install = effect; },
  } });
  const render = () => { cursor = 0; return useDubaiCallingDate(); };
  assert.equal(render().day, "2026-12-10");
  const cleanup = install();
  t.mock.timers.setTime(Date.parse("2026-12-10T20:00:00Z"));
  tick();
  assert.equal(render().day, "2026-12-11");
  render().setDay("2026-12-05");
  t.mock.timers.setTime(Date.parse("2026-12-11T20:00:00Z"));
  tick();
  assert.equal(render().day, "2026-12-05");
  render().setDay("2026-12-12");
  assert.equal(render().day, "2026-12-12");
  cleanup();
});

function crmPageHarness(session = { role: "owner" }, bank = {}) {
  let cursor;
  let effects;
  const state = [];
  const requests = [];
  const reads = [];
  let hash = "";
  const hooks = {
    useState(initial) {
      const key = cursor++;
      if (!(key in state)) state[key] = typeof initial === "function" ? initial() : initial;
      return [state[key], value => { state[key] = typeof value === "function" ? value(state[key]) : value; }];
    },
    useEffect(effect) { effects.push(effect); },
    useRef() { return { current: null }; },
  };
  const pageApi = { async get(url, { params }) {
    reads.push({ url, params });
    if (url.endsWith("/overview")) return { data: { agents: [], day: params.day, ...bank } };
    requests.push([params.view, params.page]);
    return { data: { rows: [lead], page: params.page, limit: 50, total: 301 } };
  } };
  const Page = load("../src/app/(admin)/crm/page.tsx", {
    react: hooks,
    "../../../../lib/apiClient": pageApi,
    "../../../../components/ClientFinancials": { ...financials, useClientFinancials: () => ({}) },
    "../../../../lib/adminSession": { useAdminSession: () => session },
    "../../../../lib/crm": crm,
    "../../../../lib/useDubaiCallingDate": load("../lib/useDubaiCallingDate.ts", { react: hooks, "./crm": crm }),
    "../../../../lib/crmImport": {},
    "../../../../lib/crmIbMenu": { useCrmHash: () => hash, ibSectionFor: () => null },
    "../../../../components/crm/LeadDetails": LeadDetails,
    "../../../../components/crm/DataBankRemarks": () => null,
    "../../../../components/crm/IbReferrals": () => null,
    "../../../../components/crm/LeadBoard": () => null,
    "../../../../components/crm/CallPay": () => null,
    "../../../../components/crm/CallingProgress": calling,
    "../../../../components/crm/CrmDesks": { CrmDeskNav: () => null, TeamDataBanks: () => null },
    "../../../../components/crm/CallingPeriod": () => null,
    "../../../../components/crm/SalesTargets": SalesTargets,
    "../../../../components/crm/LeadDistribution": () => null,
    "../../../../components/crm/BrowserPhone": () => null,
    "../../../../components/crm/VoigerPhone": VoigerPhone,
    "../../../../components/crm/CallAssistant": () => null,
    "../../../../components/crm/OwnerChannels": () => null,
    "../../../../components/crm/IbReportDirectory": () => null,
    "../../../../components/crm/UserAssignments": { AssignedUsers: () => null },
    "../../../../components/crm/TeamLeadAssignments": () => null,
    "../../../../components/crm/WorkConnections": () => null,
  }).default;
  function render() { cursor = 0; effects = []; return Page(); }
  async function loadRows() { effects[2](); await new Promise(setImmediate); }
  const select = tree => find(tree, node => node.type === "label" && node.props.children[0] === "Lead list").props.children[1];
  const click = (tree, label) => {
    const item = find(tree, node => ["a", "button"].includes(node.type) && node.props.children === label);
    if (item.type === "a") { hash = item.props.href; render(); }
    else item.props.onClick();
  };

  async function loadOverview() { effects[3](); await new Promise(setImmediate); }
  return { render, loadRows, loadOverview, select, click, requests, reads };
}

test("Sri Lanka report viewers and lead managers see their granted tools", async t => {
  const oldWindow = global.window, oldDocument = global.document;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  let cursor, effects;
  const state = [], requests = [];
  const permissions = ["crm_sri_lanka_reports"];
  const CallingPeriod = () => null;
  const LeadDistribution = () => null;
  const TeamLeadAssignments = () => null;
  const { default: CountryCrmDesk } = load("../components/crm/CountryCrmDesk.tsx", {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], value => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
      },
      useEffect(effect) { effects.push(effect); },
    },
    "../../lib/adminSession": { useAdminSession: () => ({ role: "manager", permissions }) },
    "../../lib/useDubaiCallingDate": { useDubaiCallingDate: () => ({ day: "2026-12-12", today: "2026-12-12", setDay() {} }) },
    "../../lib/apiClient": { async get(url, { params }) {
      requests.push({ url, params });
      if (url.endsWith("/sri-lanka")) return { data: { agents: [], available: 90,
        leads: { rows: [{ id: "test-lead", leadId: "BDFX-STUB", status: "new", phone: "XXXXX50101" }], total: 1, limit: 50 } } };
      return { data: { ...params, target: 90, agents: [] } };
    } },
    "../../lib/crm": crm,
    "../../lib/crmImport": {},
    "./CallingProgress": { ...calling, CallingRefreshStatus: () => null },
    "./CallingPeriod": CallingPeriod,
    "./SalesTargets": SalesTargets,
    "./CrmDesks": { CrmDeskNav: () => null, TeamDataBanks: () => null },
    "./LeadDistribution": LeadDistribution,
    "./TeamLeadAssignments": TeamLeadAssignments,
    "./MobileEditor": MobileEditor,
  });
  const render = country => { cursor = 0; effects = []; return CountryCrmDesk({ country }); };
  render("sri_lanka");
  for (const effect of effects) effect();
  await new Promise(setImmediate);
  assert.deepEqual(requests, [{ url: crm.crmApi + "/overview", params: { day: "2026-12-12", desk: "sri_lanka" } }]);
  const view = render("sri_lanka");
  assert.equal(find(view, node => node.type === CallingPeriod).props.team, true);
  assert.equal(find(view, node => node.type === SalesTargets).props.desk, "sri_lanka");
  assert.equal(find(view, node => node.type === LeadDistribution), undefined);
  assert.equal(find(view, node => node.type === TeamLeadAssignments), undefined);
  assert.doesNotMatch(renderToStaticMarkup(view), /Team Data Bank|Desk agent|Import Sri Lanka leads|Search leads/);
  permissions.push("crm_sri_lanka_assign");
  const managerView = render("sri_lanka");
  assert.equal(find(managerView, node => node.type === LeadDistribution).props.desk, "sri_lanka");
  assert.equal(find(managerView, node => node.type === TeamLeadAssignments).props.desk, "sri_lanka");
  assert.doesNotMatch(renderToStaticMarkup(managerView), /Team Data Bank|Desk agent|Import Sri Lanka leads/);
  permissions.push("crm_sri_lanka_lead_data");
  render("sri_lanka");
  for (const effect of effects) effect();
  await new Promise(setImmediate);
  assert.equal(requests.at(-1).url, crm.crmApi + "/sri-lanka");
  const operations = renderToStaticMarkup(render("sri_lanka"));
  assert.match(operations, /Sri Lanka Data Bank/);
  assert.match(operations, /Import Sri Lanka leads/);
  assert.match(operations, /Distribute available leads/);
  assert.match(operations, /XXXXX50101/);
  assert.doesNotMatch(operations, /Desk agent|Correct mobile|Add mobile/);
  assert.match(renderToStaticMarkup(render("indonesia")), /Access to the Indonesia desk is required/);
});

test("Voiger appears only in the Sri Lanka agent calling workspace", async t => {
  const oldWindow = global.window, oldDocument = global.document;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  const caller = { role: "manager", permissions: ["crm"], email: "caller@example.test" };
  const owner = { role: "owner" };
  for (const [session, desk, visible] of [[caller, "sri_lanka", true], [caller, null, false], [owner, "sri_lanka", false]]) {
    const page = crmPageHarness(session, { desk });
    page.render();
    await page.loadOverview();
    assert.equal(Boolean(find(page.render(), node => node.type === VoigerPhone)), visible);
  }
  const protectedDesk = crmPageHarness(caller, { desk: "sri_lanka", privateContacts: true });
  protectedDesk.render();
  await protectedDesk.loadOverview();
  assert.equal(find(protectedDesk.render(), node => node.type === VoigerPhone), undefined);
});

test("Voiger waits for the trusted frame handshake and uses the CRM-issued call reference", async t => {
  const origin = "https://app.voiger.io";
  const sent = [];
  const frame = { postMessage(message, target) { assert.equal(target, origin); sent.push(message); } };
  const effects = [];
  const controls = { current: null };
  let listen;
  let refs = 0;
  let states = 0;
  let stop;
  const originalWindow = global.window;
  global.window = { addEventListener(_event, handler) { listen = handler; }, removeEventListener() {} };
  t.after(() => { stop?.(); global.window = originalWindow; });
  const { default: Phone } = load("../components/crm/VoigerPhone.tsx", {
    react: {
      useEffect(effect) { effects.push(effect); },
      useImperativeHandle(ref, get) { ref.current = get(); },
      useRef() { return { current: refs++ === 0 ? { contentWindow: frame } : null }; },
      useState(initial) { return [states++ === 0 ? 1 : initial, () => {}]; },
    },
    "../../lib/crm": crm,
  });
  Phone({ controls, hidden: false });
  stop = effects[1]();
  const reply = (command, source = frame) => listen({ origin, source,
    data: { type: "reply", id: command.id, status: "success", data: null } });
  const prepare = async () => ({ phone: "+94771234567", trackingId: "00000000-1111-4222-8333-444444444446" });
  assert.equal(sent[0].action, "initialize");
  reply(sent[0], {});
  await assert.rejects(controls.current.dial(prepare), /Sign in/);
  assert.equal(sent.length, 1);
  reply(sent[0]);
  await new Promise(setImmediate);
  assert.equal(sent[1].action, "subscribe");
  reply(sent[1]);
  await new Promise(setImmediate);
  const call = controls.current.dial(prepare);
  await new Promise(setImmediate);
  assert.equal(sent[2].action, "dial");
  assert.deepEqual(sent[2].data, { phone: "+94771234567", tracking_id: "00000000-1111-4222-8333-444444444446" });
  reply(sent[2]);
  await call;
});

test("calling progress distinguishes a missing report from a reported zero or a partial team total", async t => {
  const oldWindow = global.window, oldDocument = global.document;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });

  const agent = { id: "caller", name: "Caller", dialerMapped: true, providerReported: false,
    verified: 0, connected: 0, uniqueConnected: 0, logged: 7, ready: 3, talkSeconds: 0 };
  const staff = { role: "manager", permissions: ["crm"], email: "caller@example.test" };
  async function cards(agents, session = staff) {
    const page = crmPageHarness(session, { agents, indiaVoiceConfigured: true, target: 90 });
    page.render();
    await page.loadOverview();
    const progress = find(page.render(), node => node.props["aria-label"] === "Calling progress");
    const metric = label => find(progress, node => node.props.label === label).props;
    return { calls: metric("Connected calls"), unique: metric("Unique connected customers"), logged: metric("Outcomes logged") };
  }
  const missing = await cards([agent]);
  assert.equal(missing.calls.value, "Awaiting 9ance");
  assert.equal(missing.unique.detail, "Daily target 90");
  assert.equal(missing.logged.value, "7");
  assert.equal((await cards([{ ...agent, dialerMapped: false }])).calls.value, "Line setup pending");
  const noPickup = await cards([{ ...agent, providerReported: true }]);
  assert.equal(noPickup.calls.value, "0");
  assert.equal(noPickup.unique.value, "0 / 90");
  const shortPickup = await cards([{ ...agent, providerReported: true, connected: 1, talkSeconds: 39 }]);
  assert.equal(shortPickup.calls.value, "1");
  assert.equal(shortPickup.unique.value, "0 / 90");
  assert.match(shortPickup.unique.detail, /At least 40 seconds of talk time/);
  const partial = await cards([agent, { ...agent, id: "other", connected: 5, uniqueConnected: 4 }], { role: "owner" });
  assert.equal(partial.calls.value, "5");
  assert.match(partial.calls.detail, /1 of 2 agents/);
  assert.equal(partial.unique.value, "4 / 180");
  const roster = await cards([{ ...agent, callTarget: 90 },
    { ...agent, id: "second-caller", callTarget: 60, connected: 5, uniqueConnected: 4 },
    { ...agent, id: "it-manager", callTarget: null, connected: 2, uniqueConnected: 2 }], { role: "owner" });
  assert.equal(roster.unique.value, "4 / 150");
  assert.equal(roster.calls.value, "5");
  assert.match(roster.calls.detail, /1 of 2 agents/);
});

test("country calling cards keep the target visible while provider reports or staff are pending", () => {
  const sriLanka = calling.CallingProgress({ desk: "sri_lanka", team: true, target: 90,
    agents: [{ id: "caller", callTarget: 90, ready: 1, logged: 4, verified: 0, connected: 0, talkSeconds: 0 }] });
  const metric = (view, label) => find(view, node => node.props.label === label).props;
  assert.equal(metric(sriLanka, "Unique connected customers").detail, "Daily target 90");
  assert.equal(metric(sriLanka, "Connected calls").value, "Awaiting Voiger reports");
  assert.equal(metric(sriLanka, "Outcomes logged").value, "4");
  const indonesia = calling.CallingProgress({ desk: "indonesia", agents: [], team: true, target: 90 });
  assert.equal(metric(indonesia, "Unique connected customers").value, "0 / 0");
  assert.equal(metric(indonesia, "Connected calls").detail, "No calling agents assigned.");
});

test("a calling team leader sees read-only member counts alongside their personal calling progress", async t => {
  const oldWindow = global.window, oldDocument = global.document;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  const leader = { id: "leader", name: "Leader", providerReported: false,
    verified: 0, connected: 0, uniqueConnected: 0, logged: 0, ready: 3, talkSeconds: 0 };
  const member = { ...leader, id: "member", name: "Team member", providerReported: true, connected: 8, uniqueConnected: 5,
    dialerMapped: true, attendance: null, lastActivityAt: "2026-12-09T08:49:00Z" };
  const response = { agents: [leader], teamReportAgents: [member, leader], target: 90 };
  for (const permissions of [["crm", "crm_team", "crm_data_bank", "crm_view"], ["crm", "crm_data_bank"]]) {
    const page = crmPageHarness({ role: "manager", permissions }, response);
    page.render(); await page.loadOverview();
    const tree = page.render();
    assert.equal(find(tree, node => node.props.label === "Connected calls").props.value, "Awaiting 9ance");
    const table = find(tree, node => node.props["aria-labelledby"] === "crm-team");
    if (permissions.includes("crm_team")) {
      const markup = renderToStaticMarkup(table);
      assert.match(markup, /Team connected calls · 8 · 1 of 2 agents reporting/);
      assert.match(markup, /Team member<.*?>5 \/ 90<.*?>8<\/td>/s);
      assert.match(markup, /9ance linked[\s\S]*No CRM check-in recorded[\s\S]*Last recorded call or outcome/);
      assert.doesNotMatch(markup, /Last CRM activity/);
      assert.doesNotMatch(markup, /Provider deskphone|Agent dialer/);
    } else assert.equal(table, undefined);
  }
  const page = crmPageHarness({ role: "manager", permissions: ["crm", "crm_team", "crm_sales_team"] }, {
    ...response, teamTargetsOnly: true, agents: [{ ...leader, callTarget: null }],
    teamReportAgents: [{ ...member, callTarget: 90 }, { ...leader, callTarget: null }],
  });
  page.render(); await page.loadOverview();
  const teamProgress = page.render();
  assert.ok(find(teamProgress, node => node.type === "h2" && node.props.children === "Team calling progress"));
  assert.equal(find(teamProgress, node => node.props.label === "Unique connected customers").props.value, "5 / 90");
  assert.equal(find(teamProgress, node => node.props.label === "Connected calls").props.value, "8");
});

test("the team sales view requires its own grant for CRM agents", () => {
  for (const permissions of [["crm"], ["crm", "crm_team", "crm_staff"], ["crm", "crm_sales_team"]]) {
    const page = crmPageHarness({ role: "manager", permissions });
    const targets = find(page.render(), node => node.type === SalesTargets);
    assert.equal(targets.props.team, permissions.includes("crm_sales_team"));
  }
  assert.equal(find(crmPageHarness().render(), node => node.type === SalesTargets).props.team, true);
});

test("a selected lead list stays selected when Data bank is opened again", async () => {
  const { render, loadRows, select, click, requests } = crmPageHarness();
  select(render()).props.onChange({ target: { value: "follow_ups" } });
  let tree = render();
  assert.equal(select(tree).props.value, "follow_ups");
  await loadRows();
  click(render(), "Next");
  render();
  await loadRows();
  click(render(), "Next");
  render();
  await loadRows();
  click(render(), "Work queue");
  click(render(), "Data bank");
  tree = render();
  assert.equal(select(tree).props.value, "follow_ups");
  await loadRows();
  select(render()).props.onChange({ target: { value: "all" } });
  render();
  await loadRows();
  assert.deepEqual(requests, [["follow_ups", 1], ["follow_ups", 2], ["follow_ups", 3], ["follow_ups", 1], ["leads", 1]]);
});

test("My Data Bank displays the caller's stock, remarks and pending-lead drill-down", async t => {
  const { window: oldWindow, document: oldDocument } = global;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false, getElementById() { return null; } };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  const personal = { total: 17, pendingToCall: 3, awaitingRemark: 2, withRemark: 13, remarks: { no_answer: 5 }, withoutRemark: 4, websiteRegistrations: 1 };
  const { render, loadOverview, click, select, loadRows, requests } = crmPageHarness(
    { role: "manager", email: "caller@example.test", permissions: ["crm", "crm_team"] },
    { myDataBank: personal, dataBank: { total: 9876, available: 456, autoAvailable: 123 } },
  );
  render();
  await loadOverview();
  const tree = render();
  const bank = find(tree, node => node.props["aria-labelledby"] === "data-bank-stock");
  const markup = renderToStaticMarkup(bank);
  assert.match(markup, /My Data Bank/);
  assert.match(markup, /Total leads assigned<\/p><p[^>]*>17</);
  assert.match(markup, /Pending to call<\/p><p[^>]*>3</);
  assert.match(markup, /Called · remark pending<\/p><p[^>]*>2</);
  assert.match(markup, /Leads with a saved remark<\/p><p[^>]*>13</);
  assert.doesNotMatch(markup, /9,876|Available to assign|automatic distribution/);
  const remarks = find(bank, node => node.props.stock === personal);
  assert.ok(remarks);
  click(bank, "View pending leads");
  assert.equal(select(render()).props.value, "pending_to_call");
  await loadRows();
  remarks.props.onOpen("outcome_no_answer");
  assert.equal(select(render()).props.value, "outcome_no_answer");
  await loadRows();
  click(bank, "View my leads");
  render();
  await loadRows();
  assert.deepEqual(requests, [["pending_to_call", 1], ["outcome_no_answer", 1], ["leads", 1]]);
});

test("a successful save shows the caller's committed stock before the next report refresh", async t => {
  const oldWindow = global.window, oldDocument = global.document;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  const initial = { total: 2, pendingToCall: 1, withRemark: 0, awaitingRemark: 1 };
  const page = crmPageHarness({ role: "manager", permissions: ["crm"] }, { myDataBank: initial });
  page.render(); await page.loadOverview(); await page.loadRows();
  page.click(page.render(), "Open to call");
  const saved = { ...initial, total: 3, pendingToCall: 2, withRemark: 1, awaitingRemark: 0, remarks: { language_barrier: 1 } };
  const details = find(page.render(), node => node.type === LeadDetails);
  details.props.onSaved(true, "language_barrier", { state: "assigned" }, saved);
  const bank = find(page.render(), node => node.props["aria-labelledby"] === "data-bank-stock");
  assert.equal(find(bank, node => node.props.stock === saved).props.stock.remarks.language_barrier, 1);
  assert.match(renderToStaticMarkup(bank), /Leads with a saved remark<\/p><p[^>]*>1</);
});

test("a data manager starts in the team bank and can switch to their own calling queue", async t => {
  const { window: oldWindow, document: oldDocument } = global;
  global.window = { setInterval() {}, clearInterval() {} };
  global.document = { hidden: false, getElementById() { return null; } };
  t.after(() => { global.window = oldWindow; global.document = oldDocument; });
  const all = { total: 1200, available: 350, autoAvailable: 210 };
  const own = { total: 20, pendingToCall: 4 };
  const { render, loadRows, loadOverview, click, reads } = crmPageHarness(
    { role: "manager", email: "manager@example.test", permissions: ["crm", "crm_assign", "crm_data_bank", "crm_lead_data"] },
    { dataBank: all, myDataBank: own, dataBankAgents: [{ id: "agent-b", name: "Agent B" }] });
  render(); await loadOverview(); await loadRows();
  assert.equal(reads[0].params.scope, "team");
  assert.equal(reads[1].params.scope, "team");
  assert.equal(reads[1].params.view, "leads");
  const tree = render();
  const card = node => find(node, item => item.props["aria-labelledby"] === "data-bank-stock");
  assert.match(renderToStaticMarkup(card(tree)), /Current Data Bank[\s\S]*1,200[\s\S]*350/);
  assert.ok(find(tree, item => item.type === "option" && item.props.children === "Agent B"));
  assert.ok(find(tree, item => item.props.id === "crm-import"));
  click(card(tree), "View available leads");
  render(); await loadRows();
  assert.equal(reads.at(-1).params.view, "unassigned");
  click(render(), "My calling workspace");
  render(); await loadRows();
  assert.equal(reads.at(-1).params.scope, undefined);
  assert.equal(reads.at(-1).params.view, "queue");
  assert.match(renderToStaticMarkup(card(render())), /My Data Bank/);
  click(render(), "Bulk assign leads");
  render(); await loadRows();
  assert.equal(reads.at(-1).params.scope, "team");
  assert.match(renderToStaticMarkup(card(render())), /Current Data Bank/);
  click(render(), "My calling workspace");
  render(); await loadRows();
  assert.equal(reads.at(-1).params.scope, undefined);
  click(render(), "Team data management");
  render(); await loadRows();
  assert.equal(reads.at(-1).params.scope, "team");
  assert.equal(reads.at(-1).params.view, "leads");
});

test("each latest remark opens its matching lead list and report-only users see counts", () => {
  const Remarks = load("../components/crm/DataBankRemarks.tsx", { "../../lib/crm": crm }).default;
  const remarks = Object.fromEntries(Object.keys(crm.OUTCOME_LABELS).map(outcome => [outcome, 0]));
  const stock = { remarks: { ...remarks, no_answer: 12, qualified: 8, account_registered: 3 }, websiteRegistrations: 5, withoutRemark: 80 };
  for (const [list, label, count] of [
    ...Object.entries(crm.OUTCOME_LABELS).map(([key, label]) => ["outcome_" + key, label, stock.remarks[key]]),
    ["registrations", "Registered on BDFX website", 5], ["without_remark", "No remark yet", 80],
  ]) {
    let selected;
    const tree = Remarks({ stock, onOpen: value => { selected = value; } });
    const button = find(tree, node => node.type === "button" && node.key === list);
    assert.ok(button);
    const markup = renderToStaticMarkup(button);
    assert.ok(markup.includes(label));
    assert.match(markup, new RegExp(">" + count + "</strong>"));
    button.props.onClick();
    assert.equal(selected, list);
  }
  const summary = renderToStaticMarkup(React.createElement(Remarks, { stock }));
  assert.doesNotMatch(summary, /<button/);
  assert.match(summary, /Account registered/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(Remarks, { onOpen() {} })), /<button|>0</);
});

test("calling stays unavailable until the mapped CRM headset is available", () => {
  const view = (record, props) => renderToStaticMarkup(React.createElement(LeadDetails, {
    lead: record, owner: false, onClose() {}, onChange() {}, ...props,
  }));
  assert.doesNotMatch(view(lead), /Call from CRM/);
  assert.match(view(lead, { browserDial() {} }), /Call from CRM/);
  assert.doesNotMatch(view(lead, { owner: true, browserDial() {} }), /Call from CRM/);
  assert.doesNotMatch(view({ ...lead, status: "closed" }, { browserDial() {} }), /Call from CRM/);
});

test("eligible callers can open both apps from a no-answer lead using its international number", () => {
  const view = (record, permissions = {}) => renderToStaticMarkup(React.createElement(LeadDetails, {
    lead: record, owner: false, mode: "unconfigured", onClose() {}, onChange() {}, ...permissions,
  }));
  const followUp = { ...lead, phone: "001 (202) 555-0101", status: "follow_up", outcome: "no_answer" };
  const markup = view(followUp);
  assert.match(markup, /href="https:\/\/t\.me\/\+12025550101" target="_blank" rel="noopener noreferrer"/);
  assert.match(markup, /href="https:\/\/wa\.me\/12025550101" target="_blank" rel="noopener noreferrer"/);
  for (const blocked of [
    view(followUp, { readOnly: true }),
    view(followUp, { owner: true }),
    view({ ...followUp, status: "closed" }),
    view({ ...followUp, outcome: "do_not_call" }),
    view({ ...followUp, outcome: "number_not_in_use" }),
    view({ ...followUp, phone: "2025550101" }),
    view({ ...followUp, phone: "+12025550101?text=unexpected" }),
  ]) {
    assert.doesNotMatch(blocked, /href="https:\/\/(?:t\.me|wa\.me)\//);
  }
});

test("9ance agents see their dialer on an assigned lead and cannot call an opted-out lead", () => {
  const view = record => renderToStaticMarkup(React.createElement(LeadDetails, {
    lead: record, owner: false, browserDial() {}, onClose() {}, onChange() {},
  }));
  assert.match(view(lead), /Call from CRM/);
  assert.doesNotMatch(view(lead), /Call via Hashmi/);
  assert.doesNotMatch(view({ ...lead, outcome: "do_not_call" }), /Call from CRM/);
});

test("agents have the requested call outcomes, in-CRM Telegram and standalone reminders on an open lead", () => {
  const view = props => renderToStaticMarkup(React.createElement(LeadDetails, { lead, owner: false, mode: "live", ...props }));
  const markup = view({});
  for (const label of ["Ringing but no response", "Switched off", "Not reachable", "Call back", "Follow up", "Number forwarded to voicemail", "No Incoming Calls", "Language Barrier", "Invalid Number"]) {
    assert.match(markup, new RegExp(">" + label + "</option>"));
  }
  assert.match(markup, /Telegram inbox/);
  assert.match(markup, /Chat on WhatsApp/);
  assert.match(markup, /Set reminder/);
  assert.match(markup, /Feedback and call history/);
  assert.doesNotMatch(markup, /Transfer lead/);
  assert.match(view({ owner: true }), /Transfer lead/);
  assert.doesNotMatch(view({ lead: { ...lead, outcome: "do_not_call" } }), /Telegram inbox|Set reminder|Chat on WhatsApp/);
});

test("a stage preview opens a record or its full scoped list", () => {
  const Board = load("../components/crm/LeadBoard.tsx", { "../../lib/crm": crm, "../ClientFinancials": financials }).default;
  let selected, stage;
  const tree = Board({ lanes: [{ stage: "worked", total: 52, rows: [{ ...lead, outcome: "switched_off", note: "Test note" }] }],
    onOpen(value) { selected = value; }, onStage(value) { stage = value; } });
  const html = renderToStaticMarkup(tree);
  assert.match(html, /In progress/);
  assert.match(html, /Switched off/);
  assert.match(html, /Test note/);
  find(tree, n => n.type === "button" && n.props.className.includes("text-left")).props.onClick();
  find(tree, n => n.type === "button" && n.props.className.includes("underline")).props.onClick();
  assert.equal(selected.id, lead.id);
  assert.equal(stage, "worked");
});

test("CRM headset calls the authorized number once and advances only on SIP progress and answer", async t => {
  let cursor = 0;
  const slots = [];
  const useSlot = initial => { const i = cursor++; if (!(i in slots)) slots[i] = initial; return i; };
  const hooks = {
    useState(initial) { const i = useSlot(initial); return [slots[i], value => { slots[i] = value; }]; },
    useRef(initial) { return slots[useSlot({ current: initial })]; },
    useEffect() {},
    useImperativeHandle(ref, create) { ref.current = create(); },
  };
  let sip, sent = 0, played = 0;
  const holdRequests = [];
  let failToSend = false;
  let disconnects = 0;
  class FixturePhone {
    constructor(server, options) {
      sip = this;
      assert.equal(options.userAgentOptions.authorizationUsername, "test-agent");
      // 9ance's WebSocket server is used with SIP.js defaults; a CRLF keep-alive stopped headsets connecting.
      assert.equal(options.userAgentOptions.transportOptions, undefined);
      assert.equal(server, "wss://sip.rpdigitalphone.com:5000/ws");
    }
    async connect() {}
    async disconnect() { disconnects++; }
    async register() { this.delegate.onRegistered(); }
    async call(target, options, request) {
      assert.equal(target, "sip:12025550100@sip.rpdigitalphone.com");
      if (failToSend) throw new Error("SIP INVITE could not be sent");
      sent++; this.events = request.requestDelegate; this.bye = options.delegate.onBye; this.muted = false;
    }
    mute() { this.muted = true; }
    unmute() { this.muted = false; }
    isMuted() { return this.muted; }
    async hold() { holdRequests.push("hold"); }
    async unhold() { holdRequests.push("resume"); }
    async hangup() { this.delegate.onCallHangup(); }
  }
  const attempts = [], reservations = [], ended = [], dispositions = [];
  let releaseFirst;
  const transport = { post: async (path, body) => {
    if (path.endsWith("/browser-dial/attempt")) {
      attempts.push(body);
      return { data: null };
    }
    if (path.endsWith("/browser-dial/end")) {
      const { disposition, ...reservation } = body;
      ended.push(reservation);
      dispositions.push(disposition);
      if (ended.length === 1) await new Promise(resolve => { releaseFirst = resolve; });
      return { data: null };
    }
    reservations.push(body.requestId);
    assert.ok(path.endsWith("/browser-dial")); assert.equal(body.leadId, "assigned");
    return { data: { phone: "+12025550100" } };
  } };
  const context = class {
    get destination() { return {}; }
    async resume() {}
    createOscillator() { return { frequency: {}, connect: volume => volume, start() {}, stop() {}, disconnect() {} }; }
    createGain() { return { gain: { setValueAtTime() {} }, connect() {}, disconnect() {} }; }
  };
  t.mock.method(global, "setInterval", () => 1);
  const previousWindow = global.window, previousAudio = global.AudioContext;
  const previousMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  global.window = { setInterval, clearInterval };
  global.AudioContext = context;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  t.after(() => {
    if (previousWindow) global.window = previousWindow; else delete global.window;
    if (previousAudio) global.AudioContext = previousAudio; else delete global.AudioContext;
    if (previousMedia) Object.defineProperty(navigator, "mediaDevices", previousMedia); else delete navigator.mediaDevices;
  });
  const DialPad = () => null;
  const Phone = load("../components/crm/BrowserPhone.tsx", { react: hooks, "../../lib/crm": crm, "./DialPad": DialPad,
    "../../lib/apiClient": transport, "sip.js/lib/platform/web": { SimpleUser: FixturePhone } }).default;
  const controls = { current: null };
  const render = () => { cursor = 0; return Phone({ user: "test-agent", controls }); };
  const button = label => find(render(), node => node.type === "button" && node.props.children === label);
  let view = render();
  const pad = () => find(render(), node => node.type === DialPad).props;
  assert.equal(pad().ready, false);
  assert.match(pad().hint, /SIP password/);
  find(view, node => node.type === "input").props.ref.current = { value: "test-only", focus() {} };
  find(view, node => node.type === "audio").props.ref.current = { play: async () => { played++; } };
  await assert.rejects(controls.current.dial({ leadId: "assigned" }), /Connect your headset/);
  find(view, node => node.type === "form").props.onSubmit({ preventDefault() {} });
  await new Promise(setImmediate);
  assert.ok(renderToStaticMarkup(render()).includes("Headset ready"));
  assert.equal(pad().ready, true);
  await pad().browserDial({ leadId: "assigned" });
  assert.equal(pad().ready, false);
  await assert.rejects(controls.current.dial({ leadId: "assigned" }), /Finish the current call/);
  assert.equal(sent, 1);
  assert.equal(attempts.length, 0);
  assert.doesNotMatch(renderToStaticMarkup(render()), /Connected|Ringing/);
  sip.events.onProgress({ message: { statusCode: 180 } });
  assert.match(renderToStaticMarkup(render()), /Ringing/);
  assert.equal(button("Hold call").props.disabled, true);
  assert.equal(button("Mute").props.disabled, true);
  assert.equal(button("End call").props.disabled, false);
  assert.ok(find(render(), node => node.props?.["aria-label"] === "Active call controls"));
  sip.delegate.onCallAnswered();
  assert.match(renderToStaticMarkup(render()), /Connected/);
  assert.equal(played, 1);
  assert.deepEqual(attempts, [{ phone: "+12025550100", requestId: reservations[0] }]);
  button("Mute").props.onClick();
  assert.equal(sip.isMuted(), true);
  const holdButton = button("Hold call");
  await Promise.all([holdButton.props.onClick(), holdButton.props.onClick()]);
  assert.equal(button("Hold call").props.disabled, true);
  assert.deepEqual(holdRequests, ["hold"]);
  sip.delegate.onCallHold(false);
  assert.match(renderToStaticMarkup(render()), /Hold declined/);
  assert.equal(button("Hold call").props.disabled, false);
  await button("Hold call").props.onClick();
  sip.delegate.onCallHold(true);
  await button("Resume call").props.onClick();
  sip.delegate.onCallHold(false);
  assert.deepEqual(holdRequests, ["hold", "hold", "resume"]);
  assert.equal(button("Hold call").props.disabled, false);
  button("Unmute").props.onClick();
  assert.equal(sip.isMuted(), false);
  button("Mute").props.onClick();
  await button("Hold call").props.onClick();
  await button("End call").props.onClick();
  sip.delegate.onCallHold(true);
  await new Promise(setImmediate);
  assert.equal(pad().ready, false);
  await assert.rejects(controls.current.dial({ leadId: "assigned" }), /Finish the current call/);
  assert.deepEqual(ended, [attempts[0]]);
  releaseFirst();
  await new Promise(setImmediate);
  assert.match(renderToStaticMarkup(render()), /Call ended/);
  assert.equal(button("Unmute"), undefined);
  await controls.current.dial({ leadId: "assigned" });
  sip.delegate.onCallAnswered();
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].requestId, reservations[1]);
  assert.ok(button("Mute"));
  assert.equal(button("Hold call").props.disabled, false);
  await button("End call").props.onClick();
  await new Promise(setImmediate);
  assert.deepEqual(ended, attempts);

  await controls.current.dial({ leadId: "assigned" });
  // SIP.js terminates the session before delivering the final response to the request delegate.
  sip.delegate.onCallHangup();
  sip.events.onReject({ message: { statusCode: 480, getHeaders: () => ['Q.850;cause=38;text="discard provider text"'] } });
  await new Promise(setImmediate);
  assert.match(renderToStaticMarkup(render()), /9ance ended the attempt \(SIP 480, Q.850 38\)/);
  assert.equal(attempts[2].requestId, reservations[2]);
  assert.deepEqual(ended[2], attempts[2]);
  assert.deepEqual(dispositions[2], { kind: "sip_reject", sip: 480, q850: 38, sipAnswered: false, registrationLost: false });
  assert.equal(pad().ready, true);

  failToSend = true;
  await assert.rejects(controls.current.dial({ leadId: "assigned" }), /SIP INVITE could not be sent/);
  assert.equal(attempts.length, 3);
  assert.deepEqual(ended[3], { phone: "+12025550100", requestId: reservations[3] });
  assert.equal(pad().ready, true);

  failToSend = false;
  await controls.current.dial({ leadId: "assigned" });
  sip.delegate.onCallAnswered();
  sip.delegate.onUnregistered();
  assert.equal(disconnects, 0);
  assert.match(renderToStaticMarkup(render()), /Connected/);
  let acceptedBye = 0;
  sip.bye({ request: { getHeaders: () => ['Q.850;cause=41;text="do not log"'] }, accept: async () => { acceptedBye++; } });
  sip.delegate.onCallHangup();
  await new Promise(setImmediate);
  assert.equal(acceptedBye, 1);
  assert.deepEqual(dispositions[4], { kind: "remote_hangup", q850: 41, sipAnswered: true, registrationLost: true });
  assert.match(renderToStaticMarkup(render()), /Q.850 41.*Reconnect your headset/);
  assert.equal(disconnects, 1);
  assert.equal(pad().ready, false);

  view = render();
  find(view, node => node.type === "input").props.ref.current = { value: "test-only", focus() {} };
  find(view, node => node.type === "form").props.onSubmit({ preventDefault() {} });
  await new Promise(setImmediate);
  await controls.current.dial({ leadId: "assigned" });
  sip.delegate.onServerDisconnect();
  await new Promise(setImmediate);
  assert.deepEqual(dispositions[5], { kind: "transport_lost", sipAnswered: false, registrationLost: false });
  assert.deepEqual(ended[5], { phone: "+12025550100", requestId: reservations[5] });
  assert.match(renderToStaticMarkup(render()), /Connection to 9ance was lost/);
});

test("CRM headset dials Indian mobiles in 9ance domestic format and keeps other numbers international", () => {
  const { sipDialTarget } = load("../components/crm/BrowserPhone.tsx", { react: {}, "../../lib/crm": crm, "./DialPad": () => null,
    "../../lib/apiClient": {}, "sip.js/lib/platform/web": {} });
  // 9ance rejected "sip:91…" with SIP 404 / Q.850 1 (unallocated number).
  assert.equal(sipDialTarget("+919876543210"), "sip:09876543210@sip.rpdigitalphone.com");
  assert.equal(sipDialTarget("+916000000000"), "sip:06000000000@sip.rpdigitalphone.com");
  // Indian landlines/short numbers and other countries are left in their international digits.
  assert.equal(sipDialTarget("+911123456789"), "sip:911123456789@sip.rpdigitalphone.com");
  assert.equal(sipDialTarget("+9198765432101"), "sip:9198765432101@sip.rpdigitalphone.com");
  assert.equal(sipDialTarget("+12025550100"), "sip:12025550100@sip.rpdigitalphone.com");
  assert.equal(sipDialTarget("+447999283366"), "sip:447999283366@sip.rpdigitalphone.com");
});

test("assignment delegates can open the team handover without losing their personal agent workspace", () => {
  for (const delegate of [true, false]) {
    const permissions = delegate ? ["crm", "crm_assign"] : ["crm"];
    const { render } = crmPageHarness({ role: "manager", email: "agent@example.test", permissions });
    const tree = render();
    assert.equal(Boolean(find(tree, n => n.type === "button" && n.props.children === "Team lead assignments")), delegate);
    assert.ok(find(tree, n => n.type === "button" && n.props.children === "My leads"));
  }
});

test("my clients opens the assigned lead for calling and keeps closed outcomes view-only", async () => {
  const h = crmPageHarness({ role: "manager", permissions: ["crm"] });
  h.click(h.render(), "My clients");
  h.render(); await h.loadRows();
  h.click(h.render(), "Open to call");
  assert.equal(find(h.render(), n => n.type === LeadDetails).props.lead.id, lead.id);
  for (const fields of [{ status: "closed" }, { outcome: "do_not_call" }, { outcome: "number_not_in_use" }])
    assert.equal(crm.canCallLead({ ...lead, ...fields }), false);
});

test("a handover clears the former agent's open contact before reloading CRM records", async () => {
  const session = { role: "manager", email: "staff@example.invalid", permissions: ["crm"], contactRevision: 1 };
  const h = crmPageHarness(session);
  h.render(); await h.loadRows();
  h.click(h.render(), "Open to call");
  assert.equal(find(h.render(), n => n.type === LeadDetails).props.lead.id, lead.id);
  session.contactRevision++;
  h.render();
  const fresh = h.render();
  assert.equal(find(fresh, n => n.type === LeadDetails), undefined);
  assert.equal(find(fresh, n => n.type === "button" && n.props.children === "Open to call"), undefined);
});

test("client financial rows preserve cents, negative net, zero balances and pending registrations", () => {
  const table = row => renderToStaticMarkup(React.createElement("table", null,
    React.createElement("tbody", null, React.createElement("tr", null, React.createElement(financials.FinancialCells, { row })))));
  const html = table({ accounts: [{ login: "10001", state: "ready", deposit: 10000, withdrawal: 12000, net: -2000, balance: 0 }] });
  for (const label of ["10001", "$100.00", "$120.00", "-$20.00", "$0.00"]) assert.ok(html.includes(label));
  assert.match(table({ accounts: [] }), /Pending/);
  assert.doesNotMatch(table({ restricted: true }), /\$0\.00|Pending/);
  assert.match(table({ accounts: [{ login: "10002", state: "unavailable" }] }), /Unavailable/);
});

test("lead uploads appear in a delegated caller's personal CRM alongside individual assignments", () => {
  for (const [permissions, expected] of [
    [["crm", "crm_assign", "crm_lead_data"], true], [["crm", "crm_assign"], false], [["crm_view", "crm_lead_data"], false],
  ]) {
    const { render } = crmPageHarness({ role: "manager", email: "agent@example.invalid", permissions });
    const tree = render();
    assert.equal(Boolean(find(tree, n => n.type === "section" && n.props["aria-labelledby"] === "crm-import")), expected);
    if (expected) {
      assert.ok(find(tree, n => n.type === "button" && n.props.children === "My leads"));
      assert.ok(find(tree, n => n.type === "h2" && n.props.children === "Upload leads"));
    }
  }
});
