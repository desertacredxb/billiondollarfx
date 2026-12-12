import Link from "next/link";
import { cardClass, dubaiDate, dubaiTime, secondaryClass, type Agent, type CountryDesk } from "../../lib/crm";
import AgentDialerForm from "./AgentDialerForm";

const number = new Intl.NumberFormat("en-GB");

export function hasCallReport(agent: Agent) {
  return agent.providerReported === true || agent.verified > 0 || agent.connected > 0 ||
    (agent.uniqueConnected ?? 0) > 0 || agent.talkSeconds > 0;
}

function Metric({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className={cardClass}><p className="text-sm text-slate-400">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-100">{value}</p>{detail && <p className="mt-1 text-xs text-slate-300">{detail}</p>}</div>;
}

type ProgressProps = {
  agents: Agent[];
  activityAgents?: Agent[];
  target: number;
  desk?: CountryDesk;
  team?: boolean;
  indiaVoiceConfigured?: boolean;
};

export function CallingProgress({ agents, activityAgents = agents, target, desk, team, indiaVoiceConfigured }: ProgressProps) {
  const reported = agents.filter(hasCallReport);
  const hasUnique = reported.some(agent => typeof agent.uniqueConnected === "number");
  const dailyTarget = number.format(team || activityAgents.length ?
    agents.reduce((sum, agent) => sum + (agent.callTarget ?? target), 0) : target);
  const emptyTeam = !!desk && !!team && !agents.length;
  const waiting = emptyTeam ? "0" : desk === "sri_lanka" ? "Awaiting Voiger reports" :
    desk === "indonesia" ? "Dialer setup pending" : !team && activityAgents[0]?.dialerMapped === false && indiaVoiceConfigured &&
    (!activityAgents[0].indiaVoiceDeskphone || !activityAgents[0].indiaVoiceAgentNumber) ? "Line setup pending" : "Awaiting 9ance";
  const detail = emptyTeam ? "No calling agents assigned." : reported.length ?
    (team ? "Call records received for " + reported.length + " of " + agents.length + " agents." : "Confirmed pickups received so far.") :
    "No dialer records received for this date.";
  const unique = agents.reduce((sum, agent) => sum + (agent.uniqueConnected || 0), 0);
  const connected = reported.reduce((sum, agent) => sum + agent.connected, 0);
  const ready = activityAgents.reduce((sum, agent) => sum + agent.ready, 0);
  const logged = activityAgents.reduce((sum, agent) => sum + agent.logged, 0);
  return <section aria-label="Calling progress" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    <Metric label="Unique connected customers" value={hasUnique || emptyTeam ? number.format(unique) + " / " + dailyTarget : waiting}
      detail={hasUnique ? "At least 40 seconds of talk time. One per customer per agent per Dubai day." : "Daily target " + dailyTarget} />
    <Metric label="Ready leads and callbacks" value={number.format(ready)} />
    <Metric label="Outcomes logged" value={number.format(logged)} />
    <Metric label="Connected calls" value={reported.length ? number.format(connected) : waiting} detail={detail} />
  </section>;
}

export function CallingRefreshStatus({ day, checkedAt, delayed }: { day: string; checkedAt: string; delayed: boolean }) {
  if (day !== dubaiDate() || !checkedAt) return null;
  return <p className="text-xs text-slate-400">{delayed ? "CRM refresh delayed. Last successful refresh " : "CRM refreshed "}
    {new Date(checkedAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Dubai" })} Dubai · Refreshes every 15 seconds</p>;
}

function AgentRow({ agent, target, desk, editable, onSave }: {
  agent: Agent; target: number; desk?: CountryDesk; editable: boolean; onSave: () => void;
}) {
  const reported = hasCallReport(agent);
  const unique = reported ? agent.uniqueConnected : undefined;
  return <tr className="border-t border-slate-700">
    <th scope="row" className="px-3 py-3 text-left font-medium">{agent.name}</th>
    <td className="px-3 py-3 tabular-nums">{agent.ready}</td>
    <td className="px-3 py-3 tabular-nums">{agent.logged}</td>
    <td className="px-3 py-3 tabular-nums">{unique ?? "—"} / {target}</td>
    <td className="px-3 py-3 tabular-nums">{unique === undefined ? "—" : Math.max(0, target - unique)}</td>
    <td className="px-3 py-3 tabular-nums">{reported ? agent.connected : "—"}</td>
    <td className="px-3 py-3 tabular-nums">{reported && agent.talkTimeAvailable !== false ? Math.floor(agent.talkSeconds / 60) + "m " + agent.talkSeconds % 60 + "s" : "—"}</td>
    <td className="px-3 py-3 tabular-nums">{agent.overdue ?? 0}</td>
    <td className="px-3 py-3">
      <p>{desk === "sri_lanka" ? "Voiger" : desk === "indonesia" ? "Dialer setup pending" :
        agent.dialerMapped ? "9ance linked" : agent.indiaVoiceDeskphone && agent.indiaVoiceAgentNumber ? "9ance service unavailable" : "9ance line pending"}</p>
      {agent.dialerMapped && !reported && <p className="text-xs text-amber-200">No 9ance call starts reported for this date.</p>}
      <p className="text-xs">{agent.attendance ? <>
        {agent.attendance.onDuty ? "CRM checked in" : "CRM checked out"} · In {dubaiTime(agent.attendance.firstIn)}
        {agent.attendance.lastOut && " · Out " + dubaiTime(agent.attendance.lastOut)} · {Math.floor(agent.attendance.seconds / 3600)}h {Math.floor(agent.attendance.seconds / 60) % 60}m
      </> : "No CRM check-in recorded"}</p>
      <p className="text-xs text-slate-300">{agent.lastActivityAt ? "Last recorded call or outcome · " + dubaiTime(agent.lastActivityAt) : "No call or outcome records on report date"}</p>
    </td>
    {editable && <td className="min-w-52 px-3 py-3"><AgentDialerForm agent={agent} onSave={onSave} /></td>}
  </tr>;
}

export function TeamCallingReport({ agents, target, desk, editDialer, manageAgents, showSummary, onSave }: {
  agents: Agent[]; target: number; desk?: CountryDesk; editDialer?: boolean; manageAgents?: boolean; showSummary?: boolean; onSave: () => void;
}) {
  const reportingMembers = showSummary ? agents.filter(hasCallReport) : undefined;
  return <section className={cardClass} aria-labelledby="crm-team">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="crm-team" className="text-lg font-semibold">Team calling report</h2>
      {manageAgents && <Link href="/staff-users" className={secondaryClass}>Manage CRM agents</Link>}
    </div>
    {reportingMembers && <p className="mt-1 text-sm text-slate-300">Team connected calls · {reportingMembers.length
      ? number.format(reportingMembers.reduce((total, agent) => total + agent.connected, 0)) : "Awaiting 9ance"} · {reportingMembers.length} of {agents.length} agents reporting</p>}
    {agents.length ? <div className="mt-4 overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="text-xs text-slate-300"><tr>{["Agent", "Ready", "Logged", "Unique pickups", "Pickups left", "Connected calls", "Talk time", "Overdue now", "Member status", ...(editDialer ? ["Agent dialer"] : [])].map(label =>
          <th scope="col" className="px-3 py-2" key={label}>{label}</th>)}</tr></thead>
        <tbody>{agents.map(agent => <AgentRow key={[agent.id, agent.indiaVoiceDeskphone, agent.indiaVoiceAgentNumber, agent.indiaVoiceSipUser, agent.indiaVoiceExtension].join(":")}
          agent={agent} target={agent.callTarget ?? target} desk={desk} editable={!!editDialer} onSave={onSave} />)}</tbody>
      </table>
    </div> : <p className="mt-3 text-sm text-slate-300">No active CRM callers for this report.</p>}
  </section>;
}
