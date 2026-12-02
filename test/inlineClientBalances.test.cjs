const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { renderToStaticMarkup } = require("react-dom/server");
const React = require("react");
const ts = require("typescript");

function mount(ids, get) {
  let rows = {};
  let cleanup;
  const hooks = {
    useState: () => [rows, update => { rows = typeof update === "function" ? update(rows) : update; }],
    useEffect: effect => { cleanup = effect(); },
  };
  const source = readFileSync(require.resolve("../components/InlineClientBalances.tsx"), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  new Function("require", "exports", compiled.outputText)(id =>
    id === "react" ? hooks : id === "../lib/apiClient" ? { default: { get } } : require(id), exports);
  exports.useInlineClientBalances(ids, 0);
  return { cleanup, markup: id => renderToStaticMarkup(React.createElement(exports.default, { row: rows[id] })) };
}

test("visible clients load automatically with separate amounts for all accounts, real zeroes and isolated errors", async () => {
  const calls = [];
  const view = mount("a,b,c", async url => {
    const path = url.split("/clients/")[1];
    calls.push(path);
    if (path === "a/balances") return { data: { accounts: [
      { accountNo: 1234, currency: "USD" }, { accountNo: 5678, currency: "USD" }, { accountNo: 9101, currency: "USD" }, { accountNo: 8300, currency: "EUR" },
    ] } };
    if (path === "a/balances/1234") return { data: { login: "1234", currency: "USD", balance: 0, checkedAt: "2026-12-01T10:00:00Z" } };
    if (path === "a/balances/5678") return { data: { login: "5678", currency: "USD", balance: 12.75, checkedAt: "2026-12-01T10:00:00Z" } };
    if (path === "b/balances") return { data: { accounts: [] } };
    throw Error("Unavailable");
  });
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["a/balances", "b/balances", "c/balances", "a/balances/1234", "a/balances/5678", "a/balances/9101"]);
  assert.match(view.markup("a"), /USD 0\.00/);
  assert.match(view.markup("a"), /USD 12\.75/);
  const [ids, amounts] = view.markup("a").split("</td>");
  assert.match(ids, /1234.*5678.*9101.*8300/);
  assert.doesNotMatch(ids, /USD/);
  assert.match(amounts, /USD 0\.00.*USD 12\.75.*Unavailable.*Unavailable/);
  assert.match(view.markup("b"), /Pending<\/td><td[^>]*>—/);
  assert.match(view.markup("c"), /Unavailable/);
  assert.doesNotMatch(view.markup("c"), /0\.00/);
  view.cleanup();
});

test("leaving a page cancels pending reads and skips the remaining clients", async () => {
  const calls = [];
  const resolves = [];
  const view = mount("a,b", url => {
    calls.push(url);
    return new Promise(done => { resolves.push(done); });
  });
  view.cleanup();
  for (const resolve of resolves) resolve({ data: { accounts: [{ accountNo: 1234, currency: "USD" }] } });
  await new Promise(setImmediate);
  assert.equal(calls.length, 2);
  assert.doesNotMatch(view.markup("a"), /1234/);
});


test("registrations and Pending appear while the provider is still reading the first balance", async () => {
  let finish;
  const view = mount("a,b", async url => {
    if (url.endsWith("/a/balances")) return { data: { accounts: [{ accountNo: 1234, currency: "USD" }] } };
    if (url.endsWith("/b/balances")) return { data: { accounts: [] } };
    return new Promise(resolve => { finish = resolve; });
  });
  await new Promise(setImmediate);
  assert.match(view.markup("a"), /1234.*Checking…/);
  assert.match(view.markup("b"), /Pending/);
  finish({ data: { login: "9999", currency: "USD", balance: 20 } });
  await new Promise(setImmediate);
  assert.match(view.markup("a"), /1234.*Unavailable/);
  assert.doesNotMatch(view.markup("a"), /20\.00/);
  view.cleanup();
});
