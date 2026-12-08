const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const Module = require("node:module");
const path = require("node:path");
const load = name => {
  const file = path.resolve(__dirname, "../lib/" + name + ".ts");
  const out = new Module(file, module);
  const original = out.require.bind(out);
  out.require = id => id === "./crmImport" ? load("crmImport") : original(id);
  out._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, file);
  return out.exports;
};
test("keeps identical originals, raw labels, blank numbers and additional columns", () => {
  const { mondusRows } = load("mondusImport");
  const header = ["Type", "Name", "Number", "ID", "Platform", "Source", "Added / joined", "Campaign"];
  const one = ["Client","Example","","0003","MT"," Ads CSV ","12/8/2026","MixedCase"];
  const rows = mondusRows([header, one, [], one, ["Lead","Other","+12025550101","","","API",""]]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(x=>x.occurrence), [1,2,1]);
  assert.equal(rows[0].source, " Ads CSV ");
  assert.equal(rows[0].sourceId, "0003");
  assert.equal(rows[0].number, "");
  assert.deepEqual(rows[0].extra, [{label:"Campaign", value:"MixedCase"}]);
});
