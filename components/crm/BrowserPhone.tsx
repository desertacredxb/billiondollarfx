"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { SimpleUser } from "sip.js/lib/platform/web";
import DialPad from "./DialPad";
import api from "../../lib/apiClient";
import { buttonClass, cardClass, crmApi, crmError, fieldClass, requestPrivateCall, secondaryClass, type BrowserDial } from "../../lib/crm";

const domain = "sip.rpdigitalphone.com";
const server = "wss://" + domain + ":5000/ws";
// An answered call sends no SIP for minutes, and an idle WebSocket can be closed by the network,
// which ends the call. A double-CRLF keep-alive (RFC 5626) keeps the signalling connection open.
const keepAliveSeconds = 15;
type CallEnd = {
  kind: "sip_reject" | "remote_hangup" | "local_hangup" | "invite_failed" | "transport_lost";
  sip?: number;
  q850?: number;
};
type Call = {
  controller: AbortController;
  invited: boolean;
  ending?: boolean;
  sipAnswered?: boolean;
  registrationLost?: boolean;
  end?: CallEnd;
  stopTone?: () => void;
  rejected?: string;
  reportAttempt?: () => void;
  savedAttempt?: Promise<void>;
  dialRequest?: { phone: string; requestId: string };
  requestedHold?: boolean;
  providerTimeout?: ReturnType<typeof setTimeout>;
};
export type PhoneControls = { dial: BrowserDial };

// 9ance routes Indian mobiles in domestic format (0 + 10 digits), the same format it uses for agent
// numbers and in its call reports. "91…" is rejected as an unallocated number (SIP 404, Q.850 1).
export function sipDialTarget(phone: string) {
  const local = /^\+91([6-9]\d{9})$/.exec(phone)?.[1];
  return "sip:" + (local ? "0" + local : phone.slice(1)) + "@" + domain;
}

function q850Cause(reasons: string[]) {
  for (const reason of reasons) {
    const raw = /(?:^|,)\s*Q\.850\s*;\s*cause\s*=\s*(\d{1,3})\s*(?=[;,]|$)/i.exec(reason)?.[1];
    const code = Number(raw);
    if (code >= 1 && code <= 127) return code;
  }
}

// Play local ringback only after the provider signals ringing. 183 with SDP carries provider audio.
function ring(context: AudioContext) {
  const tone = context.createOscillator();
  const volume = context.createGain();
  tone.frequency.value = 425;
  volume.gain.value = 0;
  tone.connect(volume).connect(context.destination);
  const pulse = () => {
    volume.gain.setValueAtTime(0.055, context.currentTime);
    volume.gain.setValueAtTime(0, context.currentTime + 1);
  };
  tone.start();
  pulse();
  const timer = window.setInterval(pulse, 4000);
  return () => { window.clearInterval(timer); tone.stop(); tone.disconnect(); volume.disconnect(); };
}

export default function BrowserPhone({ user, controls, contactRevision = 0, activeCallOnly = false, onBankChange, privateCalling = false }: { user: string; controls: Ref<PhoneControls>; contactRevision?: number; activeCallOnly?: boolean; onBankChange?: () => void; privateCalling?: boolean }) {
  const [connection, setConnection] = useState<"offline" | "connecting" | "ready">("offline");
  const [message, setMessage] = useState("");
  const [phase, setPhase] = useState<"idle" | "dialing" | "ringing" | "answered" | "ending">("idle");
  const [muted, setMuted] = useState(false);
  const [hold, setHold] = useState<"off" | "holding" | "on" | "resuming">("off");
  const [playBlocked, setPlayBlocked] = useState(false);
  const [bankNotice, setBankNotice] = useState("");
  const dialRevision = useRef(contactRevision);
  const visibleMessage = contactRevision === dialRevision.current ? message : message.replace(/\+\d{7,15}/g, "••••••");
  const password = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const context = useRef<AudioContext | null>(null);
  const phone = useRef<SimpleUser | null>(null);
  const attempt = useRef<Call | null>(null);
  const lifecycle = useRef(0);
  const registered = useRef(false);
  const connecting = useRef(false);
  const registerTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (phase !== "answered") return;
    const activeCall = () => window.dispatchEvent(new Event("crm:answered-call"));
    activeCall();
    const timer = window.setInterval(activeCall, 15000);
    return () => { window.clearInterval(timer); activeCall(); };
  }, [phase]);

  function finish(text: string) {
    attempt.current?.controller.abort();
    attempt.current?.stopTone?.();
    clearTimeout(attempt.current?.providerTimeout);
    attempt.current = null;
    setPhase("idle");
    setPlayBlocked(false);
    setMessage(text);
  }

  async function endCall(call: Call, text: string) {
    // SIP has confirmed the call ended. Keep another dial disabled until its CRM reservation is closed.
    call.invited = false;
    if (call.dialRequest) {
      call.ending = true;
      delete call.requestedHold;
      call.stopTone?.();
      delete call.stopTone;
      setPhase("ending");
      setMessage(text);
      try {
        await call.savedAttempt;
        await api.post(crmApi + "/browser-dial/end", {
          ...call.dialRequest,
          disposition: {
            kind: "other", ...call.end, sipAnswered: call.sipAnswered === true, registrationLost: call.registrationLost === true,
          },
        }, { timeout: 5000 });
      } catch {
        text += " CRM could not confirm redial is ready yet.";
      }
    }
    if (attempt.current !== call) return;
    if (call.registrationLost && !registered.current && phone.current) disconnect(text + " Reconnect your headset before calling again.");
    else finish(text);
  }

  function disconnect(text: string, transportLost = false) {
    lifecycle.current++;
    clearTimeout(registerTimeout.current);
    registered.current = false;
    connecting.current = false;
    const old = phone.current;
    phone.current = null;
    if (old) { old.delegate = undefined; void old.disconnect().catch(() => {}); }
    setConnection("offline");
    const call = attempt.current;
    if (transportLost && call?.dialRequest) {
      if (call.invited) {
        call.end ??= { kind: "transport_lost" };
        void endCall(call, text);
      }
      return;
    }
    finish(text);
  }

  useEffect(() => {
    function close() {
      lifecycle.current++;
      clearTimeout(registerTimeout.current);
      registered.current = false;
      connecting.current = false;
      attempt.current?.controller.abort();
      attempt.current?.stopTone?.();
      clearTimeout(attempt.current?.providerTimeout);
      attempt.current = null;
      const old = phone.current;
      phone.current = null;
      if (old) { old.delegate = undefined; void old.disconnect().catch(() => {}); }
      if (context.current) void context.current.close().catch(() => {});
      context.current = null;
    }
    // pagehide also runs when a browser puts this page in its back/forward cache.
    const onHide = () => { close(); setConnection("offline"); setPhase("idle"); setPlayBlocked(false); setMessage(""); };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); close(); };
  }, []);

  async function connect() {
    if (!password.current?.value || !audio.current || connecting.current || phone.current) return;
    const secret = password.current.value;
    password.current.value = "";
    connecting.current = true;
    const generation = ++lifecycle.current;
    const current = () => lifecycle.current === generation;
    setConnection("connecting");
    setMessage("Checking microphone…");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      if (!current()) return;
      const { SimpleUser } = await import("sip.js/lib/platform/web");
      if (!current() || !audio.current) return;
      const client = new SimpleUser(server, {
        aor: "sip:" + user + "@" + domain,
        media: { constraints: { audio: true, video: false }, remote: { audio: audio.current } },
        reconnectionAttempts: 0,
        userAgentOptions: {
          authorizationUsername: user, authorizationPassword: secret, logBuiltinEnabled: false,
          transportOptions: { server, keepAliveInterval: keepAliveSeconds },
        },
      });
      phone.current = client;
      client.delegate = {
        onRegistered() {
          if (!current()) return;
          clearTimeout(registerTimeout.current);
          registered.current = true;
          connecting.current = false;
          setConnection("ready");
          if (!attempt.current) setMessage("Headset ready.");
        },
        onUnregistered() {
          if (!current()) return;
          const call = attempt.current;
          if (call?.sipAnswered) {
            registered.current = false;
            call.registrationLost = true;
            return;
          }
          disconnect("Headset registration ended. Reconnect to call.");
        },
        onServerDisconnect() { if (current()) disconnect("Connection to 9ance was lost. Reconnect to call.", true); },
        onCallReceived() {
          const call = attempt.current;
          if (!current() || !privateCalling || !call?.providerTimeout || call.invited || call.ending) {
            void client.decline().catch(() => {});
            return;
          }
          clearTimeout(call.providerTimeout);
          call.invited = true;
          setPhase("ringing");
          setMessage("9ance is ringing your headset.");
        },
        onCallAnswered() {
          if (!current() || !attempt.current || attempt.current.ending) return;
          attempt.current.sipAnswered = true;
          attempt.current.reportAttempt?.();
          attempt.current.stopTone?.();
          attempt.current.stopTone = undefined;
          setPhase("answered");
          setMessage("Connected");
          void audio.current?.play().catch(() => { if (current() && attempt.current) setPlayBlocked(true); });
        },
        onCallHold(held) {
          const call = attempt.current;
          if (!current() || !call || call.requestedHold === undefined) return;
          const accepted = held === call.requestedHold;
          delete call.requestedHold;
          setHold(held ? "on" : "off");
          setMessage(accepted ? (held ? "Call on hold." : "Connected") :
            (held ? "Resume declined. Call is still on hold." : "Hold declined. Call is still connected."));
        },
        onCallHangup() {
          const call = attempt.current;
          if (!current() || !call?.invited) return;
          // SIP.js fires hangup before delivering the final rejection to the request delegate.
          queueMicrotask(() => {
            if (current() && attempt.current === call && call.invited) void endCall(call, call.rejected || "Call ended.");
          });
        },
      };
      setMessage("Connecting headset to 9ance…");
      registerTimeout.current = setTimeout(() => { if (current() && !registered.current) disconnect("9ance did not confirm headset registration."); }, 20000);
      await client.connect();
      if (current()) await client.register({ requestDelegate: { onReject: () => {
        if (current()) disconnect("9ance declined headset registration. Check your agent SIP login.");
      } } });
    } catch (err) {
      if (!current()) return;
      const reason = err instanceof DOMException ? err.name : "";
      const messages: Record<string, string> = {
        NotAllowedError: "Microphone access is blocked. Allow the microphone for this site, then connect again.",
        NotFoundError: "No microphone was found. Connect a headset or select a microphone, then try again.",
        NotReadableError: "The browser could not open the microphone. Check the selected input and try again.",
      };
      disconnect(messages[reason] || "Could not connect the headset to 9ance. Try connecting again.");
    }
  }

  const dial: BrowserDial = async target => {
    const client = phone.current;
    if (!client || !registered.current) {
      if (connecting.current) throw new Error("Wait for 9ance to confirm the headset connection.");
      password.current?.focus();
      throw new Error("Connect your headset using your line’s SIP password, then call again.");
    }
    if (attempt.current) throw new Error("Finish the current call first.");
    const call: Call = { controller: new AbortController(), invited: false };
    attempt.current = call;
    setPhase("dialing");
    setMuted(false);
    setHold("off");
    setBankNotice("");
    setMessage("Preparing call…");
    try {
      context.current ??= new AudioContext();
      await context.current.resume();
      if (attempt.current !== call) return;
      if (privateCalling) {
        if (!("leadId" in target)) throw new Error("Choose an assigned CRM lead.");
        call.providerTimeout = setTimeout(() => {
          if (attempt.current === call && !call.invited) finish("No call reached the headset. Check your assigned 9ance line.");
        }, 45_000);
        const state = await requestPrivateCall(target.leadId, call.controller.signal);
        if (attempt.current !== call || call.invited) return;
        if (state === "rejected") finish("9ance declined the call request.");
        else setMessage("Waiting for 9ance to ring your headset…");
        return;
      }
      const requestId = crypto.randomUUID();
      const { data } = await api.post<{ phone: string }>(crmApi + "/browser-dial", {
        ...target, sipUser: user, requestId,
      }, { signal: call.controller.signal, timeout: 20_000 });
      if (attempt.current !== call) return;
      if (!/^\+[1-9]\d{6,14}$/.test(data.phone)) throw new Error("Invalid assigned number.");
      call.dialRequest = { phone: data.phone, requestId };
      if ("phone" in target) onBankChange?.();
      call.reportAttempt = () => {
        // SIP can report ringing, early media and an answer for the same attempt.
        delete call.reportAttempt;
        const persist = () => api.post(crmApi + "/browser-dial/attempt", { phone: data.phone, requestId }, { timeout: 5000 });
        call.savedAttempt = persist().catch(persist).then(() => onBankChange?.()).catch(() => {
          setBankNotice("My Data Bank could not refresh this attempt. Save the lead remark to update it.");
        });
      };
      call.invited = true;
      dialRevision.current = contactRevision;
      setMessage("Dialing " + data.phone);
      await client.call(sipDialTarget(data.phone), {
        earlyMedia: true,
        delegate: { onBye: bye => {
          if (attempt.current === call && !call.ending) {
            const q850 = q850Cause(bye.request.getHeaders("Reason"));
            call.end = { kind: "remote_hangup", q850 };
            if (q850 !== undefined && q850 !== 16) call.rejected = "9ance ended the call (Q.850 " + q850 + ").";
          }
          void bye.accept().catch(() => {});
        } },
      }, {
        requestDelegate: {
          onProgress: ({ message }) => {
            if (attempt.current !== call || call.ending) return;
            if (message.statusCode === 180 || message.statusCode === 183) call.reportAttempt?.();
            if (message.statusCode === 180) {
              setMessage("Ringing " + data.phone);
              if (!call.stopTone && context.current) call.stopTone = ring(context.current);
            }
            if (message.statusCode === 183 && message.body) {
              call.stopTone?.();
              call.stopTone = undefined;
              setMessage("Connecting " + data.phone);
            }
          },
          onReject: ({ message }) => {
            if (attempt.current !== call || !call.invited || call.ending) return;
            const code = message.statusCode;
            const q850 = q850Cause(message.getHeaders("Reason"));
            call.end = { kind: "sip_reject", sip: code, q850 };
            if (code !== undefined && [480, 486, 600, 603].includes(code)) call.reportAttempt?.();
            const reason = [code === undefined ? "" : "SIP " + code, q850 === undefined ? "" : "Q.850 " + q850].filter(Boolean).join(", ");
            call.rejected = reason ? "9ance ended the attempt (" + reason + ")." : "9ance declined the call.";
          },
        },
      });
    } catch (err) {
      if (attempt.current !== call || call.ending) return;
      const text = crmError(err, "Could not start the call. Check the microphone and 9ance connection.");
      if (call.dialRequest) {
        call.end = { kind: "invite_failed" };
        await endCall(call, text);
      } else finish(text);
      throw new Error(text);
    }
  };
  useImperativeHandle(controls, () => ({ dial }));

  async function answer() {
    const call = attempt.current;
    if (phase !== "ringing" || !call || !phone.current) return;
    setPhase("dialing");
    setMessage("Connecting call…");
    try { await phone.current.answer(); }
    catch {
      if (attempt.current === call) {
        setPhase("ringing");
        setMessage("Could not answer the 9ance call.");
      }
    }
  }

  function toggleMute() {
    const client = phone.current;
    if (!client || phase !== "answered") return;
    if (client.isMuted()) client.unmute();
    else client.mute();
    setMuted(client.isMuted());
  }

  async function toggleHold() {
    const client = phone.current;
    const call = attempt.current;
    if (!client || !call || phase !== "answered" || call.requestedHold !== undefined) return;
    const placingOnHold = hold === "off";
    call.requestedHold = placingOnHold;
    setHold(placingOnHold ? "holding" : "resuming");
    setMessage(placingOnHold ? "Requesting hold…" : "Resuming call…");
    try {
      if (placingOnHold) await client.hold();
      else await client.unhold();
      // SIP.js resolves when the request is sent. onCallHold confirms the result.
    } catch {
      if (attempt.current !== call || call.requestedHold === undefined) return;
      delete call.requestedHold;
      setHold(placingOnHold ? "off" : "on");
      setMessage(placingOnHold ? "Could not hold the call. Try again." : "Could not resume the call. Try again.");
    }
  }

  async function hangup() {
    const call = attempt.current;
    if (!call || call.ending) return;
    if (!call.invited) { finish("Call cancelled."); return; }
    call.end = { kind: "local_hangup" };
    call.ending = true;
    delete call.requestedHold;
    setPhase("ending");
    setMessage("Ending call…");
    try {
      if (phase === "ringing") await phone.current?.decline();
      else await phone.current?.hangup();
    }
    catch { if (attempt.current === call) disconnect("Headset disconnected to end the call."); }
  }

  return <section hidden={activeCallOnly && phase === "idle"} className={cardClass} aria-label="CRM headset">
    <h2 className="font-semibold">9ance headset</h2>
    <audio ref={audio} autoPlay />
    {bankNotice && <p role="status" className="text-sm text-amber-200">{bankNotice}</p>}
    {connection === "offline" && phase === "idle" && <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void connect(); }}>
      <label className="text-sm">SIP password for {user}
        <input ref={password} type="password" autoComplete="off" required maxLength={256} className={fieldClass + " mt-1 block"} />
      </label>
      <button className={buttonClass}>Connect headset</button>
    </form>}
    {phase === "idle" && message && <p role="status" className="mt-2 text-sm">{visibleMessage}</p>}
    {phase !== "idle" && <div role="region" aria-label="Active call controls"
      className="fixed inset-x-2 bottom-3 z-50 mx-auto w-fit max-w-full rounded-xl border border-slate-600 bg-slate-950 px-4 py-3 text-white shadow-xl">
      <p role="status" className="mb-2 text-center text-sm">{visibleMessage}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {phase === "ringing" && <button type="button" className={buttonClass} onClick={answer}>Answer call</button>}
        <button type="button" onClick={toggleMute} disabled={phase !== "answered"} aria-pressed={muted} className={secondaryClass}>{muted ? "Unmute" : "Mute"}</button>
        <button type="button" onClick={toggleHold} disabled={phase !== "answered" || hold === "holding" || hold === "resuming"} className={secondaryClass}>
          {hold === "on" || hold === "resuming" ? "Resume call" : "Hold call"}
        </button>
        <button type="button" onClick={hangup} disabled={phase === "ending"} className="rounded-md bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50">End call</button>
      </div>
    </div>}
    {playBlocked && <button type="button" className={secondaryClass} onClick={() => {
      void audio.current?.play().then(() => setPlayBlocked(false)).catch(() => setMessage("Check this tab’s audio permission."));
    }}>Enable speaker</button>}
    {connection !== "offline" && phase === "idle" && <button type="button" className={secondaryClass + " mt-2"} onClick={() => disconnect("Headset disconnected.")}>Disconnect headset</button>}
    {!privateCalling && !activeCallOnly && <DialPad key={contactRevision} browserDial={dial} ready={connection === "ready" && phase === "idle"}
      hint={phase !== "idle" ? "Finish the current call to dial another number." : connection === "connecting"
        ? "Waiting for the headset connection…" : "Enter your SIP password above and select Connect headset."} />}
  </section>;
}
