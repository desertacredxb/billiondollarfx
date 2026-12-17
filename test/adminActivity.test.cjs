const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");

const { outputText } = ts.transpileModule(readFileSync(require.resolve("../lib/crmSession.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const compiled = new Module("adminActivityTest");
compiled._compile(outputText, "adminActivityTest.js");
const { crmSessionKey, isSameLoginRenewal, monitorAdminActivity, readAdminCredential, readCrmSession, workspaceCredential } = compiled.exports;

test("session verification may reuse a response only for a renewal of the same login and scope", () => {
  function token(overrides) {
    const payload = Buffer.from(JSON.stringify({ sub: "staff", version: 2, iat: 100, exp: 300, aud: "crm", ...overrides })).toString("base64url");
    return "fixture." + payload + ".signature";
  }
  const login = JSON.stringify(["staff", 2, 100]);
  const first = token({});
  assert.equal(isSameLoginRenewal(first, token({ exp: 400 }), login), true);
  assert.equal(isSameLoginRenewal(first, token({ exp: 400, version: 3 }), login), false);
  assert.equal(isSameLoginRenewal(first, token({ exp: 400, aud: "admin" }), login), false);
});

function browser(t, pathname) {
  let now = Date.parse("2026-12-09T08:00:00Z");
  const issuedAt = now / 1000;
  let nextTimer = 0;
  const timers = new Map();
  const values = new Map();
  const calls = [];
  let monitor;
  const previous = { window: global.window, document: global.document, localStorage: global.localStorage, fetch: global.fetch };
  const previousApi = process.env.NEXT_PUBLIC_API_BASE;
  t.after(() => {
    monitor?.stop();
    Object.assign(global, previous);
    if (previousApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE;
    else process.env.NEXT_PUBLIC_API_BASE = previousApi;
  });
  t.mock.method(Date, "now", () => now);
  function listenable() {
    const handlers = new Map();
    return {
      addEventListener(name, fn) { handlers.set(name, fn); },
      removeEventListener(name) { handlers.delete(name); },
      emit(name, fields = {}) { handlers.get(name)?.({ type: name, isTrusted: true, ...fields }); },
    };
  }
  global.window = {
    ...listenable(), location: { pathname, protocol: "https:" },
    setTimeout(fn, delay) { timers.set(++nextTimer, { fn, due: now + delay }); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
  };
  global.document = { ...listenable(), hidden: false, cookie: "" };
  global.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
  process.env.NEXT_PUBLIC_API_BASE = "https://api.example.invalid";

  function admin(exp, version = 1) {
    const payload = Buffer.from(JSON.stringify({ sub: "test-owner", version, iat: issuedAt, exp })).toString("base64url");
    return { token: `fixture.${payload}.test`, expiresAt: exp };
  }
  function storeSession(nextAdmin, crm) {
    values.set("adminToken", nextAdmin.token);
    if (crm) values.set(crmSessionKey, JSON.stringify(crm));
    else values.delete(crmSessionKey);
  }
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ ...admin(now / 1000 + 7200), crmSession: {
      token: `crm-at-${now}`, expiresAt: now / 1000 + 1800,
    } }) };
  };
  async function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
      if (!next) break;
      timers.delete(next[0]);
      now = next[1].due;
      next[1].fn();
      await new Promise(setImmediate);
    }
    now = end;
  }
  storeSession(admin(issuedAt + 7200), { token: "initial-crm", expiresAt: issuedAt + 1800 });
  const watch = (...callbacks) => { monitor = monitorAdminActivity(...callbacks); return monitor; };
  return { advance, admin, storeSession, issuedAt, calls, watch };
}

test("active admin and nested CRM use renew both credentials beyond their original expiries", async t => {
  const fixture = browser(t, "/adminDashboard");
  let expired = 0;
  const monitor = fixture.watch(() => expired++, () => assert.fail("Renewal changed the login identity"));
  window.emit("focus");
  window.emit("keydown", { isTrusted: false });
  await fixture.advance(25 * 60_000);
  assert.equal(fixture.calls.length, 0);
  window.emit("keydown");
  await fixture.advance(0);
  assert.equal(fixture.calls[0].url, "https://api.example.invalid/api/auth/admin/session/activity");
  assert.equal(readCrmSession().expiresAt, fixture.issuedAt + 55 * 60);

  window.location.pathname = "/crm/mondus-import";
  monitor.checkExpiry();
  for (let count = 0; count < 5; count += 1) {
    await fixture.advance(20 * 60_000);
    window.emit("pointerdown");
    await fixture.advance(0);
  }
  assert.ok(Date.now() / 1000 > fixture.issuedAt + 7200);
  assert.ok(readAdminCredential().expiresAt > Date.now() / 1000);
  assert.equal(workspaceCredential(window.location.pathname).token, readCrmSession().token);
  assert.match(document.cookie, /Max-Age=7200; SameSite=Strict; Secure/);
  assert.equal(expired, 0);
  assert.equal(fixture.calls.length, 6);

  await fixture.advance(30 * 60_000);
  assert.equal(expired, 1);
  assert.equal(fixture.calls.length, 6);
});

test("a renewal response from an older sign-in cannot replace the credentials from a new tab", async t => {
  const fixture = browser(t, "/crm");
  let settle;
  global.fetch = () => new Promise(resolve => { settle = resolve; });
  let changed = 0;
  fixture.watch(() => assert.fail("The new login expired"), () => changed++);
  window.emit("pointerdown");
  await fixture.advance(0);
  assert.equal(typeof settle, "function");
  const newAdmin = fixture.admin(fixture.issuedAt + 7200, 2);
  fixture.storeSession(newAdmin, { token: "new-login-crm", expiresAt: fixture.issuedAt + 1800 });
  window.emit("storage", { key: "adminToken" });
  settle({ ok: true, json: async () => ({ ...fixture.admin(fixture.issuedAt + 7300), crmSession: {
    token: "stale-crm", expiresAt: fixture.issuedAt + 1900,
  } }) });
  await new Promise(setImmediate);
  assert.equal(changed, 1);
  assert.equal(readAdminCredential().token, newAdmin.token);
  assert.equal(readCrmSession().token, "new-login-crm");
});

test("an active CRM session retries renewal after a request stalls", async t => {
  const fixture = browser(t, "/crm");
  const healthyFetch = global.fetch;
  let aborted = false;
  global.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true });
  });
  await fixture.advance(25 * 60_000);
  fixture.watch(() => assert.fail("An active CRM session expired"), () => assert.fail("The login changed"));
  window.emit("pointerdown");
  await fixture.advance(0);
  global.fetch = healthyFetch;
  await fixture.advance(15_000);
  assert.equal(aborted, true);
  assert.equal(fixture.calls.length, 1);
  assert.ok(readCrmSession().expiresAt > fixture.issuedAt + 1800);
});

test("continued activity batches renewals and extends the session from the latest input", async t => {
  const fixture = browser(t, "/crm");
  fixture.watch(() => assert.fail("An active CRM session expired"), () => assert.fail("The login changed"));
  window.emit("pointerdown");
  await fixture.advance(0);
  for (let count = 0; count < 5; count += 1) {
    await fixture.advance(10_000);
    window.emit("keydown");
  }
  assert.equal(fixture.calls.length, 1);
  await fixture.advance(10_000);
  assert.equal(fixture.calls.length, 2);
  assert.equal(JSON.parse(fixture.calls[1].options.body).idleSeconds, 10);
});

test("CRM keeps a recently active login while its old CRM token expires during an outage", async t => {
  const fixture = browser(t, "/crm/sri-lanka");
  const healthyFetch = global.fetch;
  await fixture.advance(1_795_000);
  let recovering = false;
  const monitor = fixture.watch(() => assert.fail("Active CRM login expired"), () => assert.fail("Login changed"),
    () => { recovering = true; });
  global.fetch = async () => ({ status: 503, ok: false });
  window.emit("keydown");
  await fixture.advance(5000);
  assert.equal(recovering, true);
  assert.equal(monitor.checkExpiry(), true);
  assert.equal(readCrmSession().token, "initial-crm");
  assert.ok(readAdminCredential().expiresAt > Date.now() / 1000);

  global.fetch = healthyFetch;
  await fixture.advance(10_000);
  assert.equal(fixture.calls.length, 1);
  assert.equal(JSON.parse(fixture.calls[0].options.body).idleSeconds, 15);
  assert.ok(readCrmSession().expiresAt > Date.now() / 1000);
  assert.equal(monitor.checkExpiry(), false);
});

test("CRM recovery still signs out when the server denies the current administrator credential", async t => {
  const fixture = browser(t, "/crm");
  await fixture.advance(1_795_000);
  let expired = 0;
  fixture.watch(() => expired++, () => assert.fail("Login changed"));
  global.fetch = async () => ({ status: 503, ok: false });
  window.emit("pointerdown");
  await fixture.advance(5000);
  assert.equal(expired, 0);
  global.fetch = async () => ({ status: 401, ok: false });
  await fixture.advance(10_000);
  assert.equal(expired, 1);
});
