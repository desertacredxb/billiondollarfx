import type { Row } from "read-excel-file/browser";
import { parseCsv } from "./crmImport";

const aliases = {
  type: ["type", "recordtype", "category"], name: ["name", "fullname", "clientname"],
  number: ["number", "phone", "phonenumber", "contactnumber", "mobilenumber", "mobile"],
  sourceId: ["id", "sourceid", "platformid", "tradingid"], platform: ["platform"],
  source: ["source"], joined: ["addedjoined", "addedjoineddate", "addeddate", "dateadded", "joined", "added"],
};
const fields = Object.keys(aliases) as (keyof typeof aliases)[];
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const cell = (value: Row[number]) => value instanceof Date ? value.toISOString() : String(value ?? "");
const kinds = new Set(["lead", "leads", "client", "clients", "broker", "brokers", "brokerlead", "brokerleads", "subbroker", "subbrokers"]);

export function mondusRows(sheet: Row[]) {
  const start = sheet.slice(0, 30).findIndex(row => {
    const headers = row.map(value => key(cell(value)));
    return fields.every(field => aliases[field].some(alias => headers.includes(alias)));
  });
  if (start < 0) throw new Error("Choose a Database → All export with Type, Name, Number, ID, Platform, Source and Added / joined.");
  const labels = Array.from(sheet[start], cell);
  const headers = labels.map(key);
  const positions = fields.map(field => headers.findIndex(header => aliases[field].includes(header)));
  const extras = labels.map((label, index) => ({ label, index })).filter(item => item.label && !positions.includes(item.index));
  const occurrences = new Map<string, number>();
  return sheet.slice(start + 1).flatMap((row, index) => {
    if (!row.some(value => cell(value).trim())) return [];
    const values = positions.map(position => cell(row[position]));
    if (!kinds.has(key(values[0]))) throw new Error("Unknown record type on row " + (start + index + 2) + ".");
    const [type, name, number, sourceId, platform, source, joined] = values;
    const extra = extras.map(({ label, index: column }) => ({ label, value: cell(row[column]) }));
    const signature = JSON.stringify([values, extra]);
    const occurrence = (occurrences.get(signature) || 0) + 1;
    occurrences.set(signature, occurrence);
    return [{ type, name, number, sourceId, platform, source, joined, extra, occurrence, row: start + index + 2 }];
  });
}

export async function readMondusFile(file: File) {
  if (/\.csv$/i.test(file.name)) return mondusRows(parseCsv(await file.text()));
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Choose a CSV or XLSX export.");
  const { default: readExcelFile } = await import("read-excel-file/browser");
  const sheets = await readExcelFile(file);
  const sheet = sheets.find(item => /^all$/i.test(item.sheet.trim())) || (sheets.length === 1 && sheets[0]);
  if (!sheet) throw new Error("Choose an export with one worksheet or a worksheet named All.");
  return mondusRows(sheet.data);
}
