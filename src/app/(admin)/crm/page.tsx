"use client";

import { FinancialHeaders, FinancialCells, useClientFinancials } from "../../../../components/ClientFinancials";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ibMenu, ibSectionFor, useCrmHash } from "../../../../lib/crmIbMenu";
import IbReportDirectory from "../../../../components/crm/IbReportDirectory";
import IbReferrals from "../../../../components/crm/IbReferrals";
import { Phone, RefreshCw, Upload } from "lucide-react";
import api from "../../../../lib/apiClient";
import { useAdminSession } from "../../../../lib/adminSession";
import DataBankRemarks from "../../../../components/crm/DataBankRemarks";
import LeadDetails from "../../../../components/crm/LeadDetails";
import LeadBoard from "../../../../components/crm/LeadBoard";
import AgentDialerForm from "../../../../components/crm/AgentDialerForm";
import CallingPeriod from "../../../../components/crm/CallingPeriod";
import SalesTargets from "../../../../components/crm/SalesTargets";
import CallPay from "../../../../components/crm/CallPay";
import LeadDistribution from "../../../../components/crm/LeadDistribution";
import BrowserPhone, { type PhoneControls } from "../../../../components/crm/BrowserPhone";
import VoigerPhone, { type VoigerControls } from "../../../../components/crm/VoigerPhone";
import OwnerChannels from "../../../../components/crm/OwnerChannels";
import { AssignedUsers } from "../../../../components/crm/UserAssignments";
import TeamLeadAssignments from "../../../../components/crm/TeamLeadAssignments";
import WorkConnections from "../../../../components/crm/WorkConnections";
import CallAssistant from "../../../../components/crm/CallAssistant";
import { importBatches, readCrmFile } from "../../../../lib/crmImport";
import { canCallLead,
  buttonClass, cardClass, crmApi, crmError, dubaiDate, dubaiTime, fieldClass,
  BOARD_STAGES, OUTCOME_LABELS, type BrowserDial, type BoardStage, type LeadLane, LEAD_LISTS, secondaryClass, STATUS_LABELS, type Agent, type Lead, type LeadPage, type Overview,
} from "../../../../lib/crm";

type OutcomeList = `outcome_${keyof typeof OUTCOME_LABELS}`;
type LeadList = keyof typeof LEAD_LISTS | OutcomeList;
type View = "queue" | "board" | "leads" | "clients";
type ImportResult = { imported: number; duplicates: number; emailsAdded?: number; rejected: { row: number; reason: string }[] };
type ImportSummary = { leads: number; calls: number; duplicates: number; emailsAdded: number; rejected: { row: number; reason: string; area: string }[] };
const blank: LeadPage = { rows: [], total: 0, page: 1, limit: 50 };
const number = new Intl.NumberFormat("en-GB");

function hasCallReport(agent: Agent) {
  return agent.providerReported === true || agent.verified > 0 || agent.connected > 0 ||
    (agent.uniqueConnected ?? 0) > 0 || agent.talkSeconds > 0;
}

function Metric({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className={cardClass}><p className="text-sm text-slate-400">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-100">{value}</p>{detail && <p className="mt-1 text-xs text-slate-300">{detail}</p>}</div>;
}

function AgentRow({ agent, target, editable, onSave }: { agent: Agent; target: number; editable: boolean; onSave: () => void }) {
  const reported = hasCallReport(agent);
  const unique = reported ? agent.uniqueConnected : undefined;
  return <tr className="border-t border-slate-700">
    <th scope="row" className="px-3 py-3 text-left font-medium">{agent.name}</th>
    <td className="px-3 py-3 tabular-nums">{agent.ready}</td>
    <td className="px-3 py-3 tabular-nums">{agent.logged}</td>
    <td className="px-3 py-3 tabular-nums">{unique ?? "—"} / {target}</td>
    <td className="px-3 py-3 tabular-nums">{unique === undefined ? "—" : Math.max(0, target - unique)}</td>
    <td className="px-3 py-3 tabular-nums">{reported ? agent.connected : "—"}</td>
    <td className="px-3 py-3 tabular-nums">{reported ? Math.floor(agent.talkSeconds / 60) + "m " + agent.talkSeconds % 60 + "s" : "—"}</td>
    <td className="px-3 py-3 tabular-nums">{agent.overdue ?? 0}</td>
    <td className="px-3 py-3">
      <p>{agent.dialerMapped ? "9ance linked" : agent.indiaVoiceDeskphone && agent.indiaVoiceAgentNumber ? "9ance service unavailable" : "9ance line pending"}</p>
      {agent.dialerMapped && !reported && <p className="text-xs text-amber-200">No 9ance call starts reported for this date.</p>}
      <p className="text-xs">{agent.attendance ? <>
        {agent.attendance.onDuty ? "CRM checked in" : "CRM checked out"} · In {dubaiTime(agent.attendance.firstIn)}
        {agent.attendance.lastOut && " · Out " + dubaiTime(agent.attendance.lastOut)} · {Math.floor(agent.attendance.seconds / 3600)}h {Math.floor(agent.attendance.seconds / 60) % 60}m
      </> : "No CRM check-in recorded"}</p>
      <p className="text-xs text-slate-300">{agent.lastActivityAt ? "Last recorded call or outcome · " + dubaiTime(agent.lastActivityAt) : "No call or outcome records on report date"}</p>
    </td>
    {editable && <td className="min-w-52 px-3 py-3">
      <AgentDialerForm agent={agent} onSave={onSave} />
    </td>}
  </tr>;
}

export default function CrmPage() {
  const session = useAdminSession();
  const owner = session?.role === "owner";
  const manageLeadData = owner || (session?.permissions?.includes("crm") && session.permissions.includes("crm_lead_data"));
  const readOnly = !owner && !!session?.permissions?.includes("crm_view") && !session.permissions.includes("crm");
  const reportOnly = !owner && !readOnly && !!session?.permissions?.includes("crm_team") && !session.permissions.includes("crm");
  const team = owner || readOnly || reportOnly;
  const callerWithTeamReport = session?.role === "manager" && session.permissions.includes("crm") && session.permissions.includes("crm_team");
  const hash = useCrmHash();
  const requestedIbSection = ibSectionFor(hash);
  const ibSection = owner || (!team && session?.permissions?.includes("crm")) ? requestedIbSection : null;
  const canViewTeamBank = session?.role === "manager" && session.permissions.includes("crm") && session.permissions.includes("crm_data_bank");
  const personalBank = canViewTeamBank && (hash === "#my-calling" || hash === "#calling");
  const managerBank = canViewTeamBank && !personalBank && !ibSection;
  const teamRecords = team || managerBank;
  const [ibAgent, setIbAgent] = useState("");
  const [ibSearch, setIbSearch] = useState("");
  const [ibSearchInput, setIbSearchInput] = useState("");
  const canAssign = Boolean(session) && !readOnly && !reportOnly;
  const [day, setDay] = useState(dubaiDate);
  const [chosenView, setView] = useState<View | null>(null);
  const view = chosenView ?? (managerBank ? "leads" : "queue");
  const [leadList, setLeadList] = useState<LeadList | "all">("all");
  const [queueType, setQueueType] = useState("all");
  const [boardLayout, setBoardLayout] = useState<"board" | "board_list">("board");
  const [boardStage, setBoardStage] = useState<BoardStage | "">("");
  const [lanes, setLanes] = useState<LeadLane[]>([]);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [leads, setLeads] = useState<LeadPage>(blank);
  const [selected, setSelected] = useState<Lead | null>(null);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [reserve, setReserve] = useState(false);
  const [emailOnly, setEmailOnly] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const [importResult, setImportResult] = useState<ImportSummary | null>(null);
  const [assigning, setAssigning] = useState(false);
  const headset = useRef<PhoneControls>(null);
  const voiger = useRef<VoigerControls>(null);
  const detail = useRef<HTMLDivElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const activeLead = useRef<string | null>(null);
  const advanceAfter = useRef<string | null>(null);
  const [countsCheckedAt, setCountsCheckedAt] = useState("");
  const [countsDelayed, setCountsDelayed] = useState(false);
  const [openAssignment, setOpenAssignment] = useState(false);
  const delegateAssignments = session?.permissions?.includes("crm_assign") === true && !owner;
  const [assignmentSearch, setAssignmentSearch] = useState<string | null>(null);
  const contactRevision = session?.contactRevision || 0;
  const [shownRevision, setShownRevision] = useState(contactRevision);
  if (shownRevision !== contactRevision) {
    setShownRevision(contactRevision);
    openLead(null); setLeads(blank); setLanes([]); setLoading(true);
    setSearchInput(""); setSearch(""); setIbSearch(""); setIbSearchInput("");
    setAssignmentSearch(null); setNotice(""); setActionError(""); setPage(1);
  }
  const [previousBank, setPreviousBank] = useState(personalBank);
  if (personalBank !== previousBank) {
    setPreviousBank(personalBank);
    setView(null); setLeadList("all"); setQueueType("all"); setBoardStage(""); setPage(1);
    setAgentFilter(""); setSearch(""); setSearchInput(""); setLeads(blank); setLanes([]);
    setLoading(true); setReadError(""); setAssignmentSearch(null); openLead(null);
  }
  function showAssignments(lead: Lead) {
    setAssignmentSearch(lead.leadId);
    requestAnimationFrame(() => document.getElementById("team-lead-assignments")?.scrollIntoView({ block: "start" }));
  }
  function openLead(lead: Lead | null, assign = false) {
    setOpenAssignment(assign);
    activeLead.current = lead?.id ?? null;
    advanceAfter.current = null;
    setSelected(lead);
  }
  const refresh = () => setVersion(current => current + 1);
  const requestedView = view === "board" ? boardLayout : view === "leads" && leadList !== "all" ? leadList : view;

  const recordIds = requestedView === "board" ? lanes.flatMap(lane => lane.rows.map(lead => lead.id)) : leads.rows.map(lead => lead.id);
  if (selected) recordIds.push(selected.id);
  const financials = useClientFinancials("leads", ibSection || reportOnly ? [] : recordIds, contactRevision);

  useEffect(() => {
    if (!canAssign) return;
    const controller = new AbortController();
    api.post(crmApi + "/distribute", undefined, { signal: controller.signal })
      .then(() => setVersion(current => current + 1))
      .catch(error => { if (!controller.signal.aborted) setActionError(crmError(error, "Automatic assignment could not run.")); });
    return () => controller.abort();
  }, [canAssign]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setReadError("");
    const request = reportOnly ? Promise.resolve({ data: blank }) : api.get<LeadPage | { lanes: LeadLane[] }>(crmApi + "/leads", {
      params: { view: requestedView, page, search, ...(managerBank && { scope: "team" }), ...(requestedView === "queue" ? { queue: queueType } : {}), ...(requestedView === "board_list" && boardStage ? { stage: boardStage } : {}), ...(agentFilter ? { agent: agentFilter } : {}) }, signal: controller.signal,
    });
    request.then(data => {
      if (controller.signal.aborted) return;
      if ("lanes" in data.data) { setLanes(data.data.lanes); setLeads(blank); return; }
      if (!data.data.rows.length && data.data.total > 0 && page > 1) {
        setPage(Math.max(1, Math.ceil(data.data.total / data.data.limit)));
        return;
      }
      setLeads(data.data);
      if (advanceAfter.current && requestedView === "queue") {
        const next = data.data.rows.find(lead => lead.id !== advanceAfter.current);
        openLead(next || null);
        if (!next) setNotice(current => current + " No more leads match this queue.");
      }
    }).catch(error => {
      if (!controller.signal.aborted) setReadError(crmError(error, "CRM could not load."));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [requestedView, queueType, boardStage, page, search, agentFilter, version, reportOnly, managerBank, session?.email, contactRevision]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    let reading = false;
    async function refreshCounts() {
      if (document.hidden || reading) return;
      reading = true;
      try {
        const { data } = await api.get<Overview>(crmApi + "/overview", { params: { day, ...(managerBank && { scope: "team" }) }, signal: controller.signal });
        if (!controller.signal.aborted) {
          setOverview(data);
          setCountsCheckedAt(new Date().toISOString());
          setCountsDelayed(false);
        }
      } catch { if (!controller.signal.aborted) setCountsDelayed(true); }
      finally { reading = false; }
    }
    void refreshCounts();
    const timer = day === dubaiDate() ? window.setInterval(refreshCounts, 15_000) : undefined;
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [day, session?.email, session?.role, version, managerBank]);

  useEffect(() => {
    if (selected) detail.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    if (importing) return;
    const refreshVisible = () => { if (!document.hidden) setVersion(current => current + 1); };
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [importing]);

  useEffect(() => {
    if (session?.role !== "manager" || !session.permissions.includes("crm")) return;
    const controller = new AbortController();
    api.post(crmApi + "/attendance/session", {}, { signal: controller.signal }).then(() => {
      if (!controller.signal.aborted) setVersion(v => v + 1);
    }).catch(() => { if (!controller.signal.aborted) setActionError("Your check-in could not be verified. Refresh the CRM."); });
    return () => controller.abort();
  }, [session?.role, session?.email, session?.permissions]);

  useEffect(() => {
    if (ibSection) pageHeading.current?.scrollIntoView({ block: "start" });
  }, [ibSection]);

  const bankVisible = overview?.day === day;
  useEffect(() => {
    const teamTarget = hash === "#team-data" && teamRecords && bankVisible;
    const managementTarget = manageLeadData && (hash === "#bulk-assign" || hash === "#crm-import");
    if (teamTarget || managementTarget) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [hash, teamRecords, manageLeadData, bankVisible]);

  async function assign() {
    setAssigning(true);
    setActionError("");
    setNotice("");
    try {
      const response = await api.post<{ assigned: number; busy?: boolean }>(crmApi + "/distribute");
      setNotice(response.data.busy ? "Automatic assignment is running." : response.data.assigned ? number.format(response.data.assigned) + " leads assigned." : "Agent queues already have fresh leads, or the data bank has no eligible numbers.");
      refresh();
    } catch (error) { setActionError(crmError(error, "Lead assignment could not run.")); }
    finally { setAssigning(false); }
  }

  async function upload() {
    if (!file) return;
    setImporting(true);
    setImportProgress("Reading file…");
    setActionError("");
    setNotice("");
    setImportResult(null);
    const summary: ImportSummary = { leads: 0, calls: 0, duplicates: 0, emailsAdded: 0, rejected: [] };
    let processed = 0;
    try {
      const rows = await readCrmFile(file);
      if (emailOnly) {
        const candidates = rows.leads.filter(row => row.email);
        if (!candidates.length) throw new Error("Choose a lead file with Phone and Email columns.");
        const emailsByPhone = new Map<string, Set<string>>();
        for (const row of candidates) {
          const phone = row.phone.replace(/[^\d]/g, "").replace(/^00/, "");
          const emails = emailsByPhone.get(phone) || new Set<string>();
          emails.add(row.email.trim().toLowerCase());
          emailsByPhone.set(phone, emails);
        }
        const matched = candidates.filter(row => {
          if (emailsByPhone.get(row.phone.replace(/[^\d]/g, "").replace(/^00/, ""))?.size === 1) return true;
          summary.rejected.push({ row: row.row, reason: "Conflicting email addresses for this phone.", area: "Emails" });
          return false;
        });
        for (const batch of importBatches(matched.map(({ row, phone, email }) => ({ row, phone, email })))) {
          const { data } = await api.post<{ emailsAdded: number; rejected: ImportResult["rejected"] }>(crmApi + "/import/emails", { rows: batch });
          summary.emailsAdded += data.emailsAdded;
          summary.rejected.push(...data.rejected.map(row => ({ ...row, area: "Emails" })));
          processed += batch.length;
          setImportProgress(number.format(processed) + " of " + number.format(matched.length) + " email rows checked");
        }
        setImportResult(summary);
        setNotice(number.format(summary.emailsAdded) + " missing lead emails filled.");
        setFile(null);
        return;
      }
      if (!owner && !rows.leads.length) throw new Error("Choose an Excel or CSV file with lead phone numbers.");
      const outcomes = owner ? rows.outcomes : [];
      const total = rows.leads.length + outcomes.length;
      for (const [area, field, endpoint, group] of [
        ["Leads", "leads", "/import", rows.leads],
        ["Calls", "calls", "/import/outcomes", outcomes],
      ] as const) {
        for (const batch of importBatches<{ row: number }>(group)) {
          const { data } = await api.post<ImportResult>(crmApi + endpoint, { rows: batch, ...(endpoint === "/import" && reserve ? { reserve: true } : {}) });
          summary[field] += data.imported;
          summary.emailsAdded += data.emailsAdded || 0;
          summary.duplicates += data.duplicates;
          summary.rejected.push(...data.rejected.map(row => ({ ...row, area })));
          processed += batch.length;
          setImportProgress(number.format(processed) + " of " + number.format(total) + " rows checked");
        }
      }
      setImportResult(summary);
      if (reserve) {
        setNotice("New unassigned numbers are available under Bulk assign leads.");
        setFile(null);
        refresh();
        return;
      }
      setImportProgress("Distributing available leads…");
      const { data } = await api.post<{ assigned: number; busy?: boolean }>(crmApi + "/distribute");
      setNotice(data.busy ? "Lead upload finished. Automatic assignment is running." : number.format(data.assigned) + " leads assigned.");
      setFile(null);
    } catch (error) {
      if (processed) setImportResult(summary);
      setActionError(crmError(error, "The upload could not finish. You can retry the same file."));
    } finally {
      setImporting(false);
      setImportProgress("");
      refresh();
    }
  }

  const agents = overview?.agents || [];
  const callingAgents = agents.filter(agent => agent.callTarget !== null);
  const reportAgents = team ? callingAgents : callerWithTeamReport ? overview?.teamReportAgents?.filter(agent => agent.callTarget !== null) : undefined;
  const reportingMembers = callerWithTeamReport ? reportAgents?.filter(hasCallReport) : undefined;
  const teamProgress = team || overview?.teamTargetsOnly;
  const progressAgents = overview?.teamTargetsOnly ? reportAgents ?? [] : callingAgents;
  const target = overview?.target || 90;
  const uniqueConnected = progressAgents.reduce((sum, agent) => sum + (agent.uniqueConnected || 0), 0);
  const reportedAgents = progressAgents.filter(hasCallReport);
  const connected = reportedAgents.reduce((sum, agent) => sum + agent.connected, 0);
  const hasUnique = reportedAgents.some(agent => typeof agent.uniqueConnected === "number");
  const dailyTarget = number.format(teamProgress || agents.length ? progressAgents.reduce((sum, agent) => sum + (agent.callTarget ?? target), 0) : target);
  const waiting = overview?.desk === "sri_lanka" ? "Voiger dialer" : !teamProgress && agents[0]?.dialerMapped === false && overview?.indiaVoiceConfigured &&
    (!agents[0].indiaVoiceDeskphone || !agents[0].indiaVoiceAgentNumber) ? "Line setup pending" : "Awaiting 9ance";
  const reportDetail = reportedAgents.length
    ? (teamProgress ? "Call records received for " + reportedAgents.length + " of " + progressAgents.length + " agents." : "Confirmed pickups received so far.")
    : "No dialer records received for this date.";
  const ready = (overview?.teamTargetsOnly ? progressAgents : agents).reduce((sum, agent) => sum + agent.ready, 0);
  const logged = (overview?.teamTargetsOnly ? progressAgents : agents).reduce((sum, agent) => sum + agent.logged, 0);
  const recordAgents = managerBank ? overview?.dataBankAgents || [] : agents;
  const agentNames = new Map(recordAgents.map(agent => [agent.id, agent.name]));
  const stock = teamRecords ? overview?.dataBank : overview?.myDataBank;
  const stockCards = teamRecords ? [
    ["all", "Total leads", stock?.total, "View all leads"],
    ["unassigned", "Available to assign", overview?.dataBank?.available, "View available leads"],
  ] as const : [
    ["all", "Total leads assigned", stock?.total, "View my leads"],
    ["pending_to_call", "Pending to call", overview?.myDataBank?.pendingToCall, "View pending leads"],
    ["awaiting_outcome", "Called · remark pending", overview?.myDataBank?.awaitingRemark, "View calls needing a remark"],
    ["with_remark", "Leads with a saved remark", overview?.myDataBank?.withRemark, "View remarked leads"],
  ] as const;
  const hasLine = !team && agents[0]?.dialer === "9ance" && agents[0]?.dialerMapped && overview?.indiaVoiceConfigured;
  const sipUser = hasLine && canAssign ? agents[0]?.indiaVoiceSipUser : undefined;
  const usesVoiger = !team && session?.permissions.includes("crm") && overview?.desk === "sri_lanka";
  const dialVoiger: BrowserDial = async target => {
    if (!("leadId" in target)) throw new Error("Choose one of your assigned Sri Lanka leads.");
    if (!voiger.current) throw new Error("The Voiger dialer is loading.");
    const { data } = await api.post<{ phone: string }>(crmApi + "/voiger/dial-number", { leadId: target.leadId });
    await voiger.current.dial(data.phone);
  };
  const browserDial: BrowserDial | undefined = usesVoiger ? dialVoiger : sipUser ? async target => {
    if (!headset.current) throw new Error("The CRM headset is loading.");
    await headset.current.dial(target);
  } : undefined;
  function changeView(next: View, list = leadList) {
    if (next !== view || list !== leadList || page !== 1) setLoading(true);
    setView(next);
    setLeadList(list);
    setPage(1);
    openLead(null);
  }
  function openDataBank(list: LeadList | "all") {
    setSearch("");
    setSearchInput("");
    setAgentFilter("");
    changeView("leads", list);
    document.getElementById("crm-records")?.scrollIntoView({ block: "start" });
  }
  function showBoard(layout: "board" | "board_list", stage: BoardStage | "" = "") {
    if (layout !== boardLayout || stage !== boardStage || page !== 1) setLoading(true);
    setBoardLayout(layout);
    setBoardStage(stage);
    setPage(1);
    openLead(null);
  }
  const views: { id: View; name: string }[] = [
    { id: "queue", name: "Work queue" },
    { id: "board", name: "Lead board" },
    { id: "leads", name: teamRecords ? "Data bank" : "My leads" },
    { id: "clients", name: teamRecords ? "Clients" : "My clients" },
  ];
  const listTitle = view !== "leads" || leadList === "all" ? null : leadList.startsWith("outcome_")
    ? OUTCOME_LABELS[leadList.slice(8) as keyof typeof OUTCOME_LABELS] : LEAD_LISTS[leadList as keyof typeof LEAD_LISTS];

  return (
    <div className="mx-auto max-w-[1450px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 ref={pageHeading} className="scroll-mt-20 text-3xl font-semibold tracking-tight">{ibSection ? (owner ? "Team IB" : "My IB") : overview?.desk === "sri_lanka" ? "Sri Lanka CRM" : "BDFX CRM"}</h1>
          {!ibSection && <p className="mt-2 text-sm text-slate-300">{managerBank ? "Manage leads and assignments across the team." : owner ? "Assign leads, monitor callbacks and track verified calling progress." : reportOnly ? "View team calling activity and overdue follow-ups." : readOnly ? "View lead lists and team calling reports." : "Work your assigned leads and see your client conversions."}</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {!ibSection && owner && <Link href="/crm/sri-lanka" className={secondaryClass}>Sri Lanka Data Bank</Link>}
          {!ibSection && manageLeadData && <a className={buttonClass} href="#bulk-assign">Bulk assign leads</a>}
          {!ibSection && (owner || delegateAssignments) && <button type="button" className={secondaryClass} aria-expanded={assignmentSearch !== null}
            onClick={() => setAssignmentSearch(assignmentSearch === null ? "" : null)}>Team lead assignments</button>}
          {!team && <a href={ibSection ? "#calling" : "#ib-dashboard"} className={secondaryClass}>{ibSection ? "Back to calling" : "My IB dashboard"}</a>}
          <label className="block text-xs text-slate-300">Report date · Dubai
            <input type="date" className={fieldClass + " mt-1"} value={day} onChange={event => { if (event.target.value) setDay(event.target.value); }} />
          </label>
          <button type="button" onClick={refresh} aria-label="Refresh CRM report" className={secondaryClass}><RefreshCw size={18} /></button>
        </div>
      </header>
      {!ibSection && canViewTeamBank && <nav aria-label="CRM workspace" className="flex flex-wrap gap-2">
        <a href="#team-data" className={managerBank ? buttonClass : secondaryClass}>Team data management</a>
        <a id="my-calling" href="#my-calling" className={personalBank ? buttonClass : secondaryClass}>My calling workspace</a>
      </nav>}
      {!ibSection && (owner || delegateAssignments) && assignmentSearch !== null && <TeamLeadAssignments key={assignmentSearch} initialSearch={assignmentSearch} onSaved={() => { openLead(null); refresh(); }} />}
      {!ibSection && (readError || actionError) && <p role="alert" className="rounded-lg border border-red-700/70 bg-red-950/50 p-3 text-sm text-red-200">{actionError || readError}</p>}
      {!ibSection && notice && <p role="status" className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-200">{notice}</p>}
      {!ibSection && countsDelayed && (!overview || overview.day !== day) && <p role="status" className="text-sm text-amber-200">Dialer totals could not be refreshed for this date.</p>}
      {sipUser && <BrowserPhone key={[session?.email, sipUser].join(":")} user={sipUser} controls={headset} contactRevision={contactRevision} activeCallOnly={!!ibSection} onBankChange={refresh} />}
      {usesVoiger && <VoigerPhone key={session?.email} controls={voiger} hidden={!!ibSection} />}
      {ibSection ? <>
        <nav aria-label="IB dashboard sections" className="flex flex-wrap gap-2">
          {ibMenu.map(item => <a key={item.id} href={"#" + item.id} aria-current={ibSection === item.id ? "page" : undefined}
            className={ibSection === item.id ? buttonClass : secondaryClass}>{item.label}</a>)}
        </nav>
        <div className="flex flex-wrap items-end gap-3">
          {owner && <label className="text-sm">Staff agent<select className={fieldClass + " mt-1"} value={ibAgent}
            onChange={e => { setIbAgent(e.target.value); setIbSearch(""); setIbSearchInput(""); }}>
            <option value="">All agents</option>{agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></label>}
          {ibSection === "ib-clients" && <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); setIbSearch(ibSearchInput.trim()); }}>
            <label className="text-sm">Search referred clients<input className={fieldClass + " mt-1"} value={ibSearchInput} maxLength={80}
              onChange={e => setIbSearchInput(e.target.value)} /></label><button className={secondaryClass}>Search</button>
          </form>}
        </div>
        {ibSection === "ib-dashboard" && (owner || session?.permissions.includes("ib_funding_view")) && <IbReportDirectory key={contactRevision} />}
        <IbReferrals key={[contactRevision, session?.email, ibAgent, ibSection, ibSection === "ib-clients" ? ibSearch : "", day].join("|")}
          section={ibSection} day={day} agent={owner ? ibAgent : ""} search={ibSection === "ib-clients" ? ibSearch : ""} owner={owner} team={team} version={version} />
      </> : <>
      {session && <CallingPeriod key={session.email} day={day} version={version} team={team || callerWithTeamReport} />}
      {session && (owner || session.permissions.includes("crm")) &&
        <SalesTargets key={session.email} day={day} version={version} team={owner || session.permissions.includes("crm_sales_team")} />}
      {overview && overview.day === day && <>
        {callerWithTeamReport && <h2 className="text-lg font-semibold">{teamProgress ? "Team calling progress" : "My calling progress"}</h2>}
        <section aria-label="Calling progress" className={"grid gap-3 sm:grid-cols-2 " + "xl:grid-cols-4"}>
          <Metric label="Unique connected customers" value={hasUnique ? number.format(uniqueConnected) + " / " + dailyTarget : waiting} detail={hasUnique ? "Each customer counts once per agent per day." : "Daily target " + dailyTarget} />
          <Metric label="Ready leads and callbacks" value={number.format(ready)} />
          <Metric label="Outcomes logged" value={number.format(logged)} />
          <Metric label="Connected calls" value={reportedAgents.length ? number.format(connected) : waiting} detail={reportDetail} />
        </section>
        {day === dubaiDate() && countsCheckedAt && <p className="text-xs text-slate-400">{countsDelayed ? "CRM refresh delayed. Last successful refresh " : "CRM refreshed "}{new Date(countsCheckedAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Dubai" })} Dubai · Refreshes every 15 seconds</p>}
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-300"><Phone size={16} className="text-[#d6b659]" />
          {overview.desk === "sri_lanka" ? "Use Voiger for Sri Lanka calls and save the outcome here." : teamProgress ? "Staff calling uses 9ance." : sipUser ? "Call your assigned leads with the CRM headset." :
            !overview.indiaVoiceConfigured ? "9ance service unavailable." : hasLine ? "9ance headset setup pending." : "9ance line pending."}
        </p>
        {reportAgents && <section className={cardClass} aria-labelledby="crm-team">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="crm-team" className="text-lg font-semibold">Team calling report</h2>
            {(owner || session?.permissions.includes("crm_staff")) && <Link href="/staff-users" className={secondaryClass}>Manage CRM agents</Link>}
          </div>
          {reportingMembers && <p className="mt-1 text-sm text-slate-300">Team connected calls · {reportingMembers.length
            ? number.format(reportingMembers.reduce((total, agent) => total + agent.connected, 0)) : "Awaiting 9ance"} · {reportingMembers.length} of {reportAgents.length} agents reporting</p>}
          {reportAgents.length ? <div className="mt-4 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="text-xs text-slate-300"><tr>{["Agent", "Ready", "Logged", "Unique pickups", "Pickups left", "Connected calls", "Talk time", "Overdue now", "Member status", ...(owner ? ["Agent dialer"] : [])].map(label => <th scope="col" className="px-3 py-2" key={label}>{label}</th>)}</tr></thead>
              <tbody>{reportAgents.map(agent => <AgentRow key={[agent.id, agent.indiaVoiceDeskphone, agent.indiaVoiceAgentNumber, agent.indiaVoiceSipUser, agent.indiaVoiceExtension].join(":")} agent={agent} target={agent.callTarget ?? target} editable={owner} onSave={refresh} />)}</tbody>
            </table>
          </div> : <p className="mt-3 text-sm text-slate-300">No active CRM callers for this report.</p>}
        </section>}
        <section id="team-data" className={cardClass + " scroll-mt-20"} aria-labelledby="data-bank-stock">
          <h2 className="text-lg font-semibold" id="data-bank-stock">{teamRecords ? "Current Data Bank" : "My Data Bank"}</h2>
          <p className="mt-1 text-sm text-slate-400">{teamRecords ? "Current stock across all dates." : "Your assigned leads across all dates. Saving a remark can add a fresh lead to your pending calls."}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {stockCards.map(([list, label, count, action]) =>
              <div key={list} className="rounded-lg border border-slate-700 p-3">
                <p className="text-sm text-slate-300">{label}</p>
                <p className="text-2xl font-semibold tabular-nums">{typeof count === "number" ? number.format(count) : "—"}</p>
                {!reportOnly && <button type="button" className="mt-1 text-sm text-amber-200 underline" onClick={() => openDataBank(list)}>{action}</button>}
              </div>)}
          </div>
          {teamRecords && overview.dataBank && <p className="mt-2 text-sm text-slate-400">Available for automatic distribution: {number.format(overview.dataBank.autoAvailable)}. Reserved for manual distribution: {number.format(overview.dataBank.available - overview.dataBank.autoAvailable)}.</p>}
          <DataBankRemarks stock={stock} onOpen={reportOnly ? undefined : openDataBank} />
        </section>

      </>}

      {owner && <OwnerChannels day={day} refresh={version} />}
      {owner && <WorkConnections owner />}
      {owner && <CallAssistant />}

      {manageLeadData && (
        <section className={cardClass} aria-labelledby="crm-import">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="crm-import" className="scroll-mt-20 text-lg font-semibold">{owner ? "Upload leads and call history" : "Upload leads"}</h2>
              <p className="mt-1 text-sm text-slate-300">{owner ? "Upload leads or call history as Excel or CSV." : "Upload lead phone numbers from Excel or CSV."}</p>
              {Boolean(overview?.pending) && <p className="mt-2 text-sm text-amber-200">{number.format(overview?.pending || 0)} leads are waiting for a matching CRM caller with a configured dialer.</p>}
            </div>
            <button type="button" className={secondaryClass} onClick={assign} disabled={assigning || importing}>{assigning ? "Assigning…" : "Distribute available leads"}</button>
          </div>
          {owner && <Link className="my-3 inline-block text-sm text-sky-300 underline" href="/crm/mondus-import">MT–T3T original records and import</Link>}
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void upload(); }}>
            <label className="block min-w-0 text-sm">Lead file
              <input type="file" accept=".xlsx,.csv" className={fieldClass + " mt-1 block max-w-full"} disabled={importing}
                onChange={event => setFile(event.target.files?.[0] || null)} />
            </label>
            <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={emailOnly} disabled={importing} onChange={event => setEmailOnly(event.target.checked)} />Only fill missing emails on existing leads</label>
            {!emailOnly && <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" disabled={importing} checked={reserve} onChange={event => setReserve(event.target.checked)} />Reserve fresh numbers for selected agents</label>}
            <button type="submit" disabled={!file || importing || assigning} className={buttonClass + " inline-flex items-center gap-2"}><Upload size={16} />Import file</button>
          </form>
          {importProgress && <p role="status" className="mt-3 text-sm text-slate-300">{importProgress}</p>}
          {importResult && <div className="mt-3 text-sm">
            <p>{number.format(importResult.leads)} leads added · {number.format(importResult.emailsAdded)} missing emails filled{owner && <> · {number.format(importResult.calls)} call outcomes added</>} · {number.format(importResult.duplicates)} duplicates · {number.format(importResult.rejected.length)} rows to review</p>
            {importResult.rejected.length > 0 && <ul className="mt-2 space-y-1 text-amber-200">
              {importResult.rejected.slice(0, 10).map((item, index) => <li key={item.row + "-" + index}>{item.area} row {item.row} · {item.reason}</li>)}
            </ul>}
          </div>}
        </section>
      )}

      {!team && agents[0] && <p className="text-sm" role="status">{agents[0].attendance?.onDuty ? "Checked in · " + dubaiTime(agents[0].attendance.firstIn) + " Dubai" : "No active CRM shift recorded"}</p>}
      {owner && <CallPay day={day} agents={agents} version={version} />}
      {manageLeadData && <LeadDistribution version={version} onSave={refresh} />}
      {canAssign && !owner && <WorkConnections owner={false} />}
      {view === "clients" && !teamRecords && <AssignedUsers key={contactRevision} onOpen={openLead} version={version} />}
      <div ref={detail}>
        {selected && <LeadDetails figures={financials[selected.id]} key={selected.id + String(openAssignment)} startAssignment={openAssignment} lead={selected} owner={owner} agents={agents} readOnly={readOnly || managerBank} teamBank={managerBank} browserDial={browserDial} allowNext={!teamRecords && view === "queue"} onClose={() => openLead(null)} onChange={fields => {
          setSelected(current => current?.id === selected.id ? { ...current, ...fields } : current);
          refresh();
        }} onSaved={(next, outcome, replacement, myDataBank) => {
          if (myDataBank) setOverview(current => current?.myDataBank ? { ...current, myDataBank } : current);
          if (activeLead.current === selected.id) {
            openLead(null);
            if (next && replacement?.lead) openLead(replacement.lead);
            else if (next) { advanceAfter.current = selected.id; setPage(1); setLoading(true); }
            const saved = OUTCOME_LABELS[outcome] + " saved.";
            setNotice(replacement?.state === "assigned" ? saved + " A fresh number was assigned." :
              replacement?.state === "pending" ? saved + " A fresh number will be assigned when the Data Bank has stock." : saved);
          }
          refresh();
        }} />}
      </div>
      {!reportOnly && <section id="crm-records" className={cardClass} aria-label="CRM records">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <nav className="flex flex-wrap items-end gap-2" aria-label="CRM views">
            {views.map(item => <button key={item.id} type="button" aria-pressed={view === item.id} className={view === item.id ? buttonClass : secondaryClass}
              onClick={() => changeView(item.id)}>{item.name}</button>)}
            {!teamRecords && <button type="button" className={secondaryClass} onClick={() => changeView("leads", "follow_ups")}>My follow-ups</button>}
            <label className="block text-xs text-slate-300">Lead list
              <select className={fieldClass + " mt-1"} value={view === "leads" ? leadList : ""}
                onChange={event => changeView("leads", event.target.value as LeadList | "all")}>
                <option value="" disabled>Choose a list</option>
                <option value="all">All leads</option>
                {Object.entries(LEAD_LISTS).filter(([id]) => teamRecords ? id !== "pending_to_call" : id !== "unassigned").map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                <optgroup label="Saved call outcome">{Object.entries(OUTCOME_LABELS).map(([id, label]) =>
                  <option key={id} value={"outcome_" + id}>{label}</option>)}</optgroup>
              </select>
            </label>
            {view === "queue" && <label className="block text-xs text-slate-300">Work queue filter
              <select className={fieldClass + " mt-1"} value={queueType} onChange={e => { setQueueType(e.target.value); setPage(1); openLead(null); }}>
                <option value="all">All ready numbers</option><option value="fresh">Fresh numbers</option><option value="callbacks">Due callbacks</option>
              </select>
            </label>}
          </nav>
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setSearch(searchInput.trim()); setPage(1); openLead(null); }}>
            {teamRecords && <label className="block text-xs text-slate-300">Assigned agent
              <select className={fieldClass + " mt-1"} value={agentFilter} onChange={event => { setAgentFilter(event.target.value); setPage(1); openLead(null); }}>
                <option value="">All agents</option>{recordAgents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
              </select>
            </label>}
            <label className="block text-xs text-slate-300">Search by name, phone, email or Lead ID
              <input className={fieldClass + " mt-1"} maxLength={80} value={searchInput} onChange={event => setSearchInput(event.target.value)} />
            </label>
            <button type="submit" className={secondaryClass}>Search</button>
          </form>
        </div>
        {view === "board" && <div className="mt-5 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold">{teamRecords ? "Assigned leads" : "My assigned leads"}</h2>
          <button type="button" aria-pressed={boardLayout === "board"} className={boardLayout === "board" ? buttonClass : secondaryClass} onClick={() => showBoard("board")}>Board</button>
          <button type="button" aria-pressed={boardLayout === "board_list"} className={boardLayout === "board_list" ? buttonClass : secondaryClass} onClick={() => showBoard("board_list")}>List</button>
          {boardLayout === "board_list" && <select aria-label="Filter by lead stage" className={fieldClass + " sm:w-auto"} value={boardStage} onChange={e => showBoard("board_list", e.target.value as BoardStage | "")}>
            <option value="">All stages</option>
            {Object.entries(BOARD_STAGES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>}
        </div>}
        {!teamRecords && view === "queue" && !loading && !readError && leads.rows.length > 0 && !selected && <button type="button" className={buttonClass + " mt-4"} onClick={() => openLead(leads.rows[0])}>Open next lead</button>}
        {view === "clients" && <>{team ? <IbReferrals key={[contactRevision, session?.email, agentFilter, search, day].join("|")} day={day} agent={agentFilter} search={search} owner={owner} team={team} version={version} /> : <a className={secondaryClass} href="#ib-clients">View my IB referrals</a>}
          <h2 className="text-lg font-semibold">Clients linked to CRM leads</h2></>}
        {listTitle && <h2 className="mt-4 text-base font-semibold">{listTitle}{!loading && !readError && <span className="ml-2 text-sm font-normal text-slate-300">{number.format(leads.total)} leads</span>}</h2>}
        {loading ? <p role="status" className="mt-4 text-sm text-slate-300">Loading CRM records…</p> : readError ? null :
          requestedView === "board" ? <LeadBoard figures={financials} lanes={lanes} agentNames={teamRecords ? agentNames : undefined} onOpen={openLead} onStage={stage => showBoard("board_list", stage)} /> :
          leads.rows.length === 0 ? <p className="mt-4 text-sm text-slate-300">{view === "queue" ? "No leads or callbacks are due in this queue." : view === "clients" ? "No verified clients linked to these leads yet." : "No leads match this view."}</p> :
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-300"><tr>
                <th scope="col" className="px-3 py-2">Lead</th>
                {teamRecords && <th scope="col" className="px-3 py-2">Agent</th>}
                <th scope="col" className="px-3 py-2">Source</th>
                <th scope="col" className="px-3 py-2">{view === "clients" ? "Conversion" : "Status"}</th>
                <FinancialHeaders /><th scope="col" className="px-3 py-2">Callback · Dubai</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">Open record</span></th>
              </tr></thead>
              <tbody>{leads.rows.map(lead => <tr key={lead.id} className="border-t border-slate-700">
                <th scope="row" className="min-w-40 px-3 py-3 font-medium">
                  <p>{lead.name || lead.client?.name || "Lead"}</p>
                  <p className="text-xs font-normal text-slate-300">{lead.phone}</p>
                  <p className="break-all text-xs font-normal text-slate-400">{lead.leadId}</p>
                </th>
                {teamRecords && <td className="px-3 py-3">{lead.assignmentPending ? "Awaiting " + lead.originalAgent : lead.assignedTo ? agentNames.get(lead.assignedTo) || "Inactive agent" : "Unassigned"}</td>}
                <td className="px-3 py-3">
                  {lead.source}
                  {lead.registeredAt && <p className="mt-1 text-xs text-slate-300">{lead.source === "Website registration" ? "" : "Registered · "}{dubaiTime(lead.registeredAt)}</p>}
                </td>
                <td className="px-3 py-3">{lead.outcome === "do_not_call" ? "Do not call back" : lead.client ? <span>{lead.client.firstDeposit ? "First deposit" : lead.client.kycApproved ? "KYC approved" : "Registered"}</span> : lead.outcome === "number_not_in_use" ? "Number not in use" : lead.accountOpened ? "Account opened" : STATUS_LABELS[lead.status] || lead.status}
                  {lead.outcome && lead.outcome !== "do_not_call" && lead.outcome !== "number_not_in_use" && <p className="mt-1 text-xs text-slate-300">{OUTCOME_LABELS[lead.outcome]}</p>}
                </td>
                <FinancialCells row={financials[lead.id]} /><td className="whitespace-nowrap px-3 py-3">{lead.followUpAt ? dubaiTime(lead.followUpAt) : "—"}</td>
                <td className="whitespace-nowrap px-3 py-3"><button type="button" className={secondaryClass} onClick={() => openLead(lead)}>{teamRecords || !canCallLead(lead) ? "View" : "Open to call"}</button>{(owner || delegateAssignments) && lead.status !== "closed" && lead.outcome !== "do_not_call" && lead.outcome !== "number_not_in_use" && <button type="button" className={secondaryClass + " ml-2"} onClick={() => owner ? openLead(lead, true) : showAssignments(lead)}>Assign to</button>}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        {!loading && !readError && (page > 1 || leads.total > leads.limit) && <nav aria-label="Lead pages" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <div className="flex gap-2">
            <button type="button" className={secondaryClass} disabled={page <= 1} onClick={() => { setPage(page - 1); openLead(null); }}>Previous</button>
            <button type="button" className={secondaryClass} disabled={page * leads.limit >= leads.total} onClick={() => { setPage(page + 1); openLead(null); }}>Next</button>
          </div>
          <p>{number.format(leads.total)} records · Page {leads.page} of {Math.max(1, Math.ceil(leads.total / leads.limit))}</p>
        </nav>}
      </section>}

      {canAssign && !owner && <CallAssistant />}
      </>}
    </div>
  );
}
