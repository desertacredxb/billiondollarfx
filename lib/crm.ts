import api from "./apiClient";

export const crmApi = process.env.NEXT_PUBLIC_API_BASE + "/api/crm";
export const countryDesks = {
  sri_lanka: { name: "Sri Lanka", slug: "sri-lanka" },
  indonesia: { name: "Indonesia", slug: "indonesia" },
} as const;
export type CountryDesk = keyof typeof countryDesks;
export type CrmDesk = "india" | CountryDesk;
export const OUTCOME_LABELS = {
  ringing_but_no_response: "Ringing but no response",
  switched_off: "Switched off",
  not_reachable: "Not reachable",
  call_back: "Call back",
  follow_up: "Follow up",
  number_forwarded_to_voicemail: "Number forwarded to voicemail",
  no_answer: "No answer",
  busy: "Busy",
  no_incoming_calls: "No Incoming Calls",
  language_barrier: "Language Barrier",
  wrong_number: "Wrong number",
  invalid_number: "Invalid Number",
  number_not_in_use: "Number not in use",
  connected: "Connected",
  not_interested: "Not interested",
  qualified: "Interested",
  account_registered: "Account registered",
  do_not_call: "Do not call back",
};
export const STATUS_LABELS: Record<string, string> = {
  new: "New",
  follow_up: "Callback",
  worked: "Attempted",
  qualified: "Interested",
  closed: "Closed",
};

export const LEAD_LISTS = {
  unassigned: "Available for assignment",
  pending_to_call: "Pending to call",
  without_remark: "No remark yet",
  with_remark: "Leads with a saved remark",
  awaiting_outcome: "Attempted · outcome pending",
  registrations: "Website registrations",
  follow_ups: "Follow-ups",
  interested: "Interested",
  account_opened: "Account opened",
  purchased: "Purchased data",
  number_not_in_use: "Number not in use",
  do_not_call: "Do not call back",
} as const;
export const fieldClass = "w-full rounded-lg border border-slate-600 bg-[#0b1423] px-3 py-2 text-sm text-white";
export const buttonClass = "rounded-lg bg-[#d6b659] px-4 py-2 text-sm font-semibold text-black hover:bg-[#e8cc80] disabled:opacity-50";
export const secondaryClass = "rounded-lg border border-slate-600 px-3 py-2 text-sm font-medium text-slate-100 hover:border-[#d6b659] disabled:opacity-50";
export const cardClass = "rounded-xl border border-slate-700 bg-[#101827] p-4 sm:p-5";

export type Agent = {
  id: string;
  name: string;
  dialer?: "9ance" | "external";
  indiaVoiceExtension?: string;
  indiaVoiceSipUser?: string;
  indiaVoiceDeskphone?: string;
  indiaVoiceAgentNumber?: string;
  dialerMapped?: boolean;
  providerReported?: boolean;
  uniqueConnected?: number;
  callTarget?: number | null;
  attendance?: { firstIn: string; lastOut: string | null; onDuty: boolean; seconds: number } | null;
  lastActivityAt?: string | null;
  overdue?: number;
  ready: number;
  logged: number;
  verified: number;
  connected: number;
  talkSeconds: number;
  talkTimeAvailable?: boolean;
};

export type DataBankSummary = {
  total: number;
  remarks?: Record<keyof typeof OUTCOME_LABELS, number>;
  withoutRemark?: number;
  websiteRegistrations?: number;
};

export type PersonalDataBank = DataBankSummary & { pendingToCall: number; awaitingRemark?: number; withRemark?: number };

export type Overview = {
  day: string;
  target: number;
  owner: boolean;
  desk?: CountryDesk;
  dataBank?: (DataBankSummary & { available: number; autoAvailable: number }) | null;
  dataBankAgents?: { id: string; name: string }[];
  myDataBank?: PersonalDataBank | null;
  pending: number | null;
  agents: Agent[];
  teamReportAgents?: Agent[];
  teamTargetsOnly?: boolean;
  indiaVoiceConfigured?: boolean;
  privateContacts?: boolean;
};

export type Lead = {
  id: string;
  leadId: string;
  name: string;
  phone: string;
  email: string;
  source: string;
  assignedTo: string | null;
  assignmentPending: boolean;
  originalAgent: string;
  status: string;
  followUpAt: string | null;
  note: string;
  registeredAt?: string;
  accountOpened?: boolean;
  outcome?: keyof typeof OUTCOME_LABELS;
  client?: { id: string; name: string; registeredAt: string; kycApproved: boolean; firstDeposit: boolean };
};

export function canCallLead(lead: Lead) {
  return lead.status !== "closed" && lead.outcome !== "do_not_call" && lead.outcome !== "number_not_in_use";
}

export const BOARD_STAGES = {
  new: "New", follow_up: "Waiting for callback", worked: "In progress",
  qualified: "Interested", account_opened: "Account opened", closed: "Closed",
} as const;
export type BoardStage = keyof typeof BOARD_STAGES;
export type LeadLane = { stage: BoardStage; total: number; rows: Lead[] };

export type Replacement = { state: "pending" | "assigned" | "inactive" | "none"; lead?: Lead };

export type LeadPage = { rows: Lead[]; total: number; page: number; limit: number };

export type BrowserDial = (target: { leadId: string } | { phone: string }) => Promise<void>;

export function leadChatLinks(phone?: string | null) {
  const international = phone?.trim().replace(/^00/, "+") || "";
  if (!/^\+[\d\s().-]+$/.test(international)) return null;
  const digits = international.replace(/\D/g, "");
  if (!/^[1-9]\d{6,14}$/.test(digits)) return null;

  return { telegram: `https://t.me/+${digits}`, whatsapp: `https://wa.me/${digits}` };
}

export async function requestPrivateCall(leadId: string, signal?: AbortSignal) {
  const { data } = await api.post<{ state: "accepted" | "rejected" | "pending" | "unconfirmed" }>(
    crmApi + "/leads/" + leadId + "/dial", { requestId: crypto.randomUUID() }, { signal },
  );
  return data.state;
}

export function crmError(error: unknown, fallback: string) {
  return api.isAxiosError(error) && typeof error.response?.data?.message === "string"
    ? error.response.data.message : error instanceof Error && !api.isAxiosError(error) ? error.message : fallback;
}

export function dubaiDate() {
  return new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
}

export function dubaiTime(time: string) {
  return new Date(time).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai" });
}
