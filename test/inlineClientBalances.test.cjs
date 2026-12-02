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
      { accountNo: 1234, currency: "USD" }, { accountNo: 5678, currency: "EUR" }, { accountNo: 9101, currency: "USD" },
    ] } };
    if (path === "a/balances/1234") return { data: { login: "1234", currency: "USD", balance: 0, checkedAt: "2026-12-01T10:00:00Z" } };
    if (path === "a/balances/5678") return { data: { login: "5678", currency: "EUR", balance: 12.75, checkedAt: "2026-12-01T10:00:00Z" } };
    if (path === "b/balances") return { data: { accounts: [] } };
    throw Error("Unavailable");
  });
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["a/balances", "a/balances/1234", "a/balances/5678", "a/balances/9101", "b/balances", "c/balances"]);
  assert.match(view.markup("a"), /USD 0\.00/);
  assert.match(view.markup("a"), /EUR 12\.75/);
  assert.match(view.markup("a"), /Balance unavailable/);
  assert.match(view.markup("b"), /No live MT5 account/);
  assert.match(view.markup("c"), /Balance unavailable/);
  assert.doesNotMatch(view.markup("c"), /0\.00/);
  view.cleanup();
});

test("leaving a page cancels pending reads and skips the remaining clients", async () => {
  const calls = [];
  let resolve;
  const view = mount("a,b", url => {
    calls.push(url);
    return new Promise(done => { resolve = done; });
  });
  view.cleanup();
  resolve({ data: { accounts: [{ accountNo: 1234, currency: "USD" }] } });
  await new Promise(setImmediate);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(view.markup("a"), /1234/);
});
