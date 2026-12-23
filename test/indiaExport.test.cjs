const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const Module = require("node:module");
const path = require("node:path");
const load = name => {
  const file = path.resolve(__dirname, "../lib/" + name + ".ts");
  const out = new Module(file, module);
  out._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, file);
  return out.exports;
};
const { createIndiaExport, sendToMondus } = load("indiaExport");
const { parseCsv } = load("crmImport");
const lead = (n, extra = {}) => ({ leadId: "L" + n, phone: "+91" + (9000000000 + n), name: "Demo", email: "", source: "Ads", originalAgent: "",
  assignedTo: "", assignedAt: null, status: "new", outcome: "", outcomeAt: null, followUpAt: null, note: "", registeredAt: null, createdAt: null, hold: "", ...extra });
const text = file => file.parts.join("");

test("splits Mondus files at 10,000 rows across batches without losing a lead", () => {
  const out = createIndiaExport();
  const all = Array.from({ length: 20_001 }, (_, n) => lead(n));
  for (let i = 0; i < all.length; i += 5000) out.add(all.slice(i, i + 5000));
  const { mondus, backup, moving, held } = out.result();
  assert.deepEqual(mondus.map(file => file.rows), [10_000, 10_000, 1]);
  assert.deepEqual([backup.rows, moving, held], [20_001, 20_001, 0]);
  const phones = mondus.flatMap(file => parseCsv(text(file)).slice(1).map(row => row[2]));
  assert.deepEqual(phones, all.map(item => item.phone.slice(3)));
  assert.equal(parseCsv(text(backup)).length, 20_002);
});

test("splits before the Mondus 10 MB limit", () => {
  const out = createIndiaExport();
  out.add(Array.from({ length: 5000 }, (_, n) => lead(n, { note: "न".repeat(1500) })));
  const { mondus } = out.result();
  assert.ok(mondus.length > 1);
  assert.equal(mondus.reduce((sum, file) => sum + file.rows, 0), 5000);
  for (const file of mondus) assert.ok(Buffer.byteLength(text(file)) < 10 * 1024 * 1024);
});

test("held leads stay in the backup only, with the reason", () => {
  const out = createIndiaExport();
  out.add([lead(1), lead(2, { hold: "Do not call back" })]);
  const { mondus, backup, held } = out.result();
  assert.equal(held, 1);
  assert.equal(mondus[0].rows, 1);
  assert.doesNotMatch(text(mondus[0]), /9000000002/);
  assert.equal(parseCsv(text(backup))[2].at(-1), "Do not call back");
});

test("keeps quotes, commas and line breaks, fills required fields and disarms formulas", () => {
  const out = createIndiaExport();
  out.add([lead(1, { name: '=HYPERLINK("x")', source: "", note: 'Said "yes", call\nlater\u0000', outcome: "call_back", outcomeAt: "2026-12-01T10:00:00.000Z", email: "a@example.com" }), lead(2, { name: "  " })]);
  const rows = parseCsv(text(out.result().mondus[0]));
  assert.deepEqual(rows[0], ["Campaign Name", "Name", "Contact Number", "Note"]);
  assert.deepEqual(rows[1], ["BDFX CRM", ' =HYPERLINK("x")', "9000000001",
    'BDFX CRM lead L1\nE-mail: a@example.com\nLast remark: call back (2026-12-01)\nNote: Said "yes", call\nlater']);
  assert.equal(rows[2][1], "Lead");
  assert.equal(parseCsv(text(out.result().backup))[1][1], " +919000000001");
});

test("no leads makes no Mondus file", () => {
  assert.deepEqual(createIndiaExport().result().mondus, []);
});

test("sends the Mondus files, never the backup, and only to the Mondus portal", () => {
  const out = createIndiaExport();
  out.add([lead(1), lead(2, { hold: "Do not call back" })]);
  const { mondus } = out.result();
  const sent = [];
  const tab = { closed: false, postMessage: (...args) => sent.push(args) };
  assert.equal(sendToMondus(tab, mondus), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], "https://portal.mondusgroup.com");
  assert.deepEqual(sent[0][0], { type: "bdfx-india-leads", files: mondus });
  assert.doesNotMatch(JSON.stringify(sent[0][0]), /9000000002/);
  assert.equal(sendToMondus({ ...tab, closed: true }, mondus), false);
  assert.equal(sendToMondus(null, mondus), false);
  assert.equal(sendToMondus(tab, []), false);
  assert.equal(sent.length, 1);
});
