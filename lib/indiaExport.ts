export type IndiaLead = {
  leadId: string; phone: string; name: string; email: string; source: string; originalAgent: string;
  assignedTo: string; assignedAt: string | null; status: string; outcome: string; outcomeAt: string | null;
  followUpAt: string | null; note: string; registeredAt: string | null; createdAt: string | null; hold: string;
};
export type ExportFile = { name: string; rows: number; parts: string[] };

const MONDUS_ORIGIN = "https://portal.mondusgroup.com";

// Hands the import files to the Mondus tab that opened this page. The browser delivers them to that site only.
export function sendToMondus(target: Pick<Window, "closed" | "postMessage"> | null, files: ExportFile[]) {
  if (!target || target.closed || !files.length) return false;
  target.postMessage({ type: "bdfx-india-leads", files }, MONDUS_ORIGIN);
  return true;
}

// The Mondus import refuses files over 10,000 rows or 10 MB.
const MAX_ROWS = 10_000;
const MAX_BYTES = 9_000_000;
const mondusHeader = ["Campaign Name", "Name", "Contact Number", "Note"];
const backupColumns: [string, keyof IndiaLead][] = [
  ["Lead ID", "leadId"], ["Phone", "phone"], ["Name", "name"], ["Email", "email"], ["Source", "source"],
  ["Original agent", "originalAgent"], ["Assigned agent ID", "assignedTo"], ["Assigned at", "assignedAt"],
  ["Status", "status"], ["Last remark", "outcome"], ["Remark at", "outcomeAt"], ["Follow up at", "followUpAt"],
  ["Note", "note"], ["Registered at", "registeredAt"], ["Created at", "createdAt"], ["Not moved because", "hold"],
];

function cell(value: string | null) {
  // Control characters are refused by the Mondus database; line breaks and tabs are fine inside quotes.
  const text = (value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  // A leading space stops Excel running the text as a formula. Mondus trims it on import.
  const safe = /^[=+\-@\t\r]/.test(text) ? " " + text : text;
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}
const line = (values: (string | null)[]) => values.map(cell).join(",") + "\r\n";

function mondusNote(lead: IndiaLead) {
  return [
    "BDFX CRM lead " + lead.leadId,
    lead.email && "E-mail: " + lead.email,
    lead.outcome && "Last remark: " + lead.outcome.replace(/_/g, " ") + (lead.outcomeAt ? " (" + lead.outcomeAt.slice(0, 10) + ")" : ""),
    lead.followUpAt && "Follow up: " + lead.followUpAt.slice(0, 10),
    lead.note && "Note: " + lead.note,
  ].filter(Boolean).join("\n");
}

export function createIndiaExport() {
  const encoder = new TextEncoder();
  const backup: ExportFile = { name: "bdfx-india-backup-all.csv", rows: 0, parts: ["\uFEFF" + line(backupColumns.map(([label]) => label))] };
  const mondus: ExportFile[] = [];
  let bytes = 0;
  let held = 0;
  return {
    add(leads: IndiaLead[]) {
      const backupLines: string[] = [];
      const lines: string[] = [];
      const flush = () => { if (lines.length) mondus[mondus.length - 1].parts.push(lines.splice(0).join("")); };
      for (const lead of leads) {
        backupLines.push(line(backupColumns.map(([, key]) => lead[key])));
        backup.rows++;
        if (lead.hold) { held++; continue; }
        const text = line([lead.source.trim().slice(0, 160).trim() || "BDFX CRM", lead.name.trim() || "Lead", lead.phone.slice(3), mondusNote(lead)]);
        const size = encoder.encode(text).length;
        const file = mondus[mondus.length - 1];
        if (!file || file.rows >= MAX_ROWS || bytes + size > MAX_BYTES) {
          flush();
          mondus.push({ name: "mondus-india-" + String(mondus.length + 1).padStart(3, "0") + ".csv", rows: 0, parts: ["\uFEFF" + line(mondusHeader)] });
          bytes = 0;
        }
        lines.push(text);
        mondus[mondus.length - 1].rows++;
        bytes += size;
      }
      flush();
      backup.parts.push(backupLines.join(""));
    },
    result: () => ({ backup, mondus, held, moving: backup.rows - held }),
  };
}
