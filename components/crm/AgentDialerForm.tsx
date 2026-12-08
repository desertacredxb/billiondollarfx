"use client";
import { useState } from "react";
import api from "../../lib/apiClient";
import { crmApi, crmError, fieldClass, secondaryClass, type Agent } from "../../lib/crm";

export type AgentLine = Pick<Agent, "id" | "indiaVoiceDeskphone" | "indiaVoiceExtension" | "indiaVoiceSipUser" | "indiaVoiceAgentNumber">;

export default function AgentDialerForm({ agent, onSave }: { agent: AgentLine; onSave: () => void }) {
  const [deskphone, setDeskphone] = useState(agent.indiaVoiceDeskphone || "");
  const [extension, setExtension] = useState(agent.indiaVoiceExtension || "");
  const [sipUser, setSipUser] = useState(agent.indiaVoiceSipUser || "");
  const [agentNumber, setAgentNumber] = useState(agent.indiaVoiceAgentNumber || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const payload = { deskphone: deskphone.trim(), extension: extension.trim(), agentNumber: agentNumber.trim(), sipUser: sipUser.trim() };
      await api.patch(crmApi + "/team/" + agent.id + "/9ance", payload);
      setMessage("Dialer saved.");
      onSave();
    } catch (error) { setError(crmError(error, "Mapping could not be saved.")); }
    finally { setBusy(false); }
  }
  const unchanged = deskphone.trim() === (agent.indiaVoiceDeskphone || "") &&
    extension.trim() === (agent.indiaVoiceExtension || "") &&
    sipUser.trim() === (agent.indiaVoiceSipUser || "") &&
    agentNumber.trim() === (agent.indiaVoiceAgentNumber || "");
  return <>
    <form className="grid gap-2" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="text-xs">Provider deskphone<input className={fieldClass} maxLength={17} value={deskphone} onChange={event => setDeskphone(event.target.value)} /></label>
      <label className="text-xs">Provider extension<input className={fieldClass} maxLength={17} value={extension} onChange={event => setExtension(event.target.value)} /></label>
      <label className="text-xs">SIP username for CRM headset<input className={fieldClass} maxLength={80} value={sipUser} onChange={event => setSipUser(event.target.value)} /></label>
      <label className="text-xs">Agent number with country code<input className={fieldClass} type="tel" maxLength={24} value={agentNumber} onChange={event => setAgentNumber(event.target.value)} /></label>
      <button type="submit" className={secondaryClass} disabled={busy || unchanged}>{busy ? "Saving…" : "Save dialer"}</button>
    </form>
    {message && <p role="status" className="mt-1 text-xs">{message}</p>}
    {error && <p role="alert" className="mt-1 text-xs text-red-300">{error}</p>}
  </>;
}
