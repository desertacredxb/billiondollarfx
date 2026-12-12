"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { cardClass, secondaryClass } from "../../lib/crm";

const origin = "https://app.voiger.io";
const connectionHelp = "Sign in to the Sri Lanka workspace in Voiger, then retry the connection.";

type Reply = { type: "reply"; id: string; status: "success" | "error"; data?: unknown; error?: { code?: string } };
type CallEvent = { type: "event"; module: string; event: string; data?: { tracking_id?: string } };
type Command =
  | { module: "integrations"; action: "initialize"; data: Record<string, never> }
  | { module: "live_calls"; action: "subscribe"; data: Record<string, never> }
  | { module: "live_calls"; action: "dial"; data: { phone: string; tracking_id: string } };
type PreparedDial = { phone: string; trackingId?: string };
export type VoigerControls = { dial: (prepare: () => Promise<PreparedDial>) => Promise<void> };

const callStatus: Record<string, string> = {
  connecting: "Connecting the call…",
  ringing: "Ringing…",
  answered: "Call answered.",
  ended: "Call ended. Save the outcome on the lead.",
};

export default function VoigerPhone({ controls, hidden }: { controls: Ref<VoigerControls>; hidden: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const connectedDial = useRef<VoigerControls["dial"] | null>(null);
  const [frameLoad, setFrameLoad] = useState(0);
  const [retry, setRetry] = useState(0);
  const [connection, setConnection] = useState("Loading Voiger…");
  const [needsRetry, setNeedsRetry] = useState(false);
  const [call, setCall] = useState("");

  useImperativeHandle(controls, () => ({
    async dial(prepare) {
      if (!connectedDial.current) throw new Error(connectionHelp);
      await connectedDial.current(prepare);
    },
  }), []);

  useEffect(() => {
    if (call !== callStatus.answered) return;
    const keepSessionActive = () => window.dispatchEvent(new Event("crm:answered-call"));
    keepSessionActive();
    const timer = setInterval(keepSessionActive, 15000);
    return () => { clearInterval(timer); keepSessionActive(); };
  }, [call]);

  useEffect(() => {
    const target = frame.current?.contentWindow;
    if (!frameLoad || !target) return;
    const replies = new Map<string, (reply: Reply | null) => void>();
    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let tracking = "";
    let sending = false;

    function receive(event: MessageEvent<Reply | CallEvent>) {
      if (event.origin !== origin || event.source !== target || !event.data) return;
      const message = event.data;
      if (message.type === "reply") replies.get(message.id)?.(message);
      else if (message.type === "event" && message.module === "live_calls"
        && tracking && message.data?.tracking_id === tracking && Object.hasOwn(callStatus, message.event)) {
        setCall(callStatus[message.event]);
        if (message.event === "ended") tracking = "";
      }
    }

    function send(command: Command): Promise<Reply | null> {
      const id = crypto.randomUUID();
      return new Promise(resolve => {
        const finish = (reply: Reply | null) => {
          clearTimeout(timeout);
          replies.delete(id);
          resolve(reply);
        };
        const timeout = setTimeout(() => finish(null), 15_000);
        replies.set(id, finish);
        target?.postMessage({ v: 1, type: "command", id, ...command }, origin);
      });
    }

    async function dial(prepare: () => Promise<PreparedDial>) {
      if (sending || tracking) throw new Error("Finish the current Voiger call before starting another.");
      sending = true;
      let reply: Reply | null;
      try {
        const { phone, trackingId } = await prepare();
        if (stopped) throw new Error("Voiger reloaded. Retry after it reconnects.");
        tracking = trackingId || crypto.randomUUID();
        setCall("Sending call to Voiger…");
        reply = await send({ module: "live_calls", action: "dial", data: { phone, tracking_id: tracking } });
      } finally {
        sending = false;
      }
      if (stopped) throw new Error("Voiger reloaded. Check the dialer for the call status.");
      if (reply?.status === "success") {
        setCall(current => current === "Sending call to Voiger…" ? "Call requested in Voiger." : current);
        return;
      }
      tracking = "";
      setCall("");
      if (!reply) throw new Error("Voiger did not confirm the request. Check the dialer before trying again.");
      if (reply.error?.code === "unauthenticated" || reply.error?.code === "forbidden") {
        throw new Error("Sign in to Voiger with your Sri Lanka agent account.");
      }
      throw new Error("Voiger could not dial. Check the microphone, caller number and phone registration.");
    }

    async function connect(timeouts = 0) {
      let reply = await send({ module: "integrations", action: "initialize", data: {} });
      if (stopped) return;
      if (reply?.status === "success" && reply.data === null) {
        reply = await send({ module: "live_calls", action: "subscribe", data: {} });
        if (stopped) return;
        if (reply?.status === "success") {
          connectedDial.current = dial;
          setConnection("Voiger connected");
          setNeedsRetry(false);
          return;
        }
      }
      if (reply?.error?.code === "unauthenticated" || reply?.error?.code === "not_ready") {
        setConnection("Sign in to the Sri Lanka workspace in the dialer.");
        setNeedsRetry(true);
      } else if (!reply && timeouts < 2) {
        retryTimer = setTimeout(() => void connect(timeouts + 1), 400 * 2 ** timeouts);
      } else {
        setConnection("Voiger connection pending. Sign in and check that Voiger allows this CRM address.");
        setNeedsRetry(true);
      }
    }

    window.addEventListener("message", receive);
    void connect();
    return () => {
      stopped = true;
      connectedDial.current = null;
      window.removeEventListener("message", receive);
      clearTimeout(retryTimer);
      for (const finish of replies.values()) finish(null);
    };
  }, [frameLoad, retry]);

  function reconnect() {
    connectedDial.current = null;
    setConnection("Connecting to Voiger…");
    setNeedsRetry(false);
    setCall("");
  }

  return <section className={cardClass} aria-label="Sri Lanka dialer" hidden={hidden}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Voiger</h2>
        <p role="status" className="text-sm text-slate-300">{call || connection}</p>
      </div>
      {needsRetry && <div className="flex flex-wrap gap-2">
        <a href={origin} target="_blank" rel="noopener noreferrer" className={secondaryClass}>Open Voiger</a>
        <button type="button" className={secondaryClass} onClick={() => {
          reconnect();
          setRetry(value => value + 1);
        }}>Retry connection</button>
      </div>}
    </div>
    <iframe ref={frame} src={origin + "/?dialerMode=true"} title="Voiger Sri Lanka dialer" allow="microphone"
      referrerPolicy="origin" className="h-[28rem] w-full rounded-lg border border-slate-700 bg-slate-950"
      onLoad={() => { reconnect(); setFrameLoad(value => value + 1); }} />
  </section>;
}
