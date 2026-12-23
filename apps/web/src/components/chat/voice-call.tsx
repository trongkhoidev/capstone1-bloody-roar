"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import type { CallSignal } from "@bloody-roar/shared/types";
import { Button } from "@/components/ui/button";
import { useToastState } from "@/lib/toast";
import { useCallTone } from "./call-tone";
import { useUiPreferences } from "@/lib/ui-preferences";

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
const ICE_SERVERS = ((): RTCIceServer[] => {
  try {
    const parsed: unknown = JSON.parse(process.env.NEXT_PUBLIC_ICE_SERVERS || "null");
    const valid = Array.isArray(parsed) && parsed.length && parsed.every((server) => typeof server?.urls === "string" || (Array.isArray(server?.urls) && server.urls.every((url: unknown) => typeof url === "string")));
    return valid ? parsed : DEFAULT_ICE_SERVERS;
  } catch {
    return DEFAULT_ICE_SERVERS;
  }
})();
export const callRooms = { mounted: new Set<string>(), accept: null as { conversationId: string; callId: string; until: number } | null, ringing: new Map<string, { callerName: string; callId: string; rang: { at?: number }; heardAt: number }>() };
export const ACCEPT_WINDOW_MS = 45_000;
const ENDED_REASON = { declined: "The other party declined the call.", "no-answer": "No answer." };
type CallState = "idle" | "calling" | "ringing" | "connecting" | "live";
type ActiveCall = { pc: RTCPeerConnection; stream: MediaStream; queue: Promise<void> };
const CONNECT_MS = 45_000;
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

export function VoiceCall({ socket, conversationId }: { socket: Socket; conversationId: string }) {
  const { t, rich } = useUiPreferences();
  const [state, setState] = useState<CallState>("idle");
  const [caller, setCaller] = useState("");
  const [rang, setRang] = useState<{ at?: number }>();
  const [invited, setInvited] = useState(false);
  const [muted, setMuted] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [, setError] = useToastState("error");
  const [, setInfo] = useToastState("info");
  const outgoing = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const call = useRef<ActiveCall | null>(null);
  const session = useRef(0);
  const mutedRef = useRef(false);
  const answering = useRef(false);
  const ringingCall = useRef("");
  const [ringingId, setRingingId] = useState("");
  useCallTone(state === "ringing" ? "ring" : state === "calling" && invited ? "ringback" : null, state === "ringing" ? rang : undefined);

  const cleanup = useCallback(() => {
    session.current += 1;
    outgoing.current = false;
    answering.current = false;
    call.current?.stream.getTracks().forEach((track) => track.stop());
    call.current?.pc.close();
    call.current = null;
    if (audio.current) audio.current.srcObject = null;
    setState("idle");
    setInvited(false);
    mutedRef.current = false;
    setMuted(false);
  }, []);

  const hangUp = useCallback((event: "call:end" | "call:decline") => {
    callRooms.ringing.delete(conversationId);
    socket.emit(event, conversationId);
    cleanup();
  }, [socket, conversationId, cleanup]);

  const openLine = async () => {
    const opened = session.current;
    const stream = await navigator.mediaDevices?.getUserMedia({ audio: true }).catch(() => null);
    if (session.current !== opened) {
      stream?.getTracks().forEach((track) => track.stop());
      return null;
    }
    if (!stream) {
      setError("Microphone access is blocked. Allow it in the browser to call.");
      return null;
    }
    for (const track of stream.getAudioTracks()) track.enabled = !mutedRef.current;
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setError("Could not start the call. Check the ICE server settings.");
      return null;
    }
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.onicecandidate = (event) => { if (event.candidate) socket.emit("call:signal", conversationId, { candidate: event.candidate.toJSON() }); };
    pc.ontrack = (event) => {
      audio.current ??= new Audio();
      audio.current.srcObject = event.streams[0] ?? null;
      void audio.current.play().catch(() => setError("The browser blocked call audio. Click the page and try again."));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        socket.emit("call:connected", conversationId);
        setStartedAt(Date.now());
        setNow(Date.now());
        setState("live");
      }
      if (pc.connectionState === "failed") {
        setError("The network blocked a direct connection. A TURN server may be needed.");
        hangUp("call:end");
      }
    };
    call.current = { pc, stream, queue: Promise.resolve() };
    return call.current;
  };

  const startCall = async () => {
    setState("calling");
    outgoing.current = true;
    const started = session.current;
    if (!await openLine()) return session.current === started ? cleanup() : undefined;
    socket.emit("call:invite", conversationId, (error?: string) => {
      if (session.current !== started) return;
      if (!error) return setInvited(true);
      setError(error);
      cleanup();
    });
  };

  const accept = async () => {
    if (answering.current) return;
    answering.current = true;
    setState("connecting");
    const accepted = session.current;
    if (!await openLine()) return session.current === accepted ? hangUp("call:decline") : undefined;
    callRooms.ringing.delete(conversationId);
    if (callRooms.accept?.conversationId === conversationId) callRooms.accept = null;
    socket.emit("call:accept", conversationId, ringingCall.current, (error?: string) => {
      if (!error || session.current !== accepted) return;
      setError(error);
      cleanup();
    });
  };

  useEffect(() => {
    callRooms.mounted.add(conversationId);
    const ringingFrom = callRooms.ringing.get(conversationId);
    if (ringingFrom !== undefined) {
      setCaller(ringingFrom.callerName);
      setRang(ringingFrom.rang);
      ringingCall.current = ringingFrom.callId;
      setRingingId(ringingFrom.callId);
      setState("ringing");
      window.dispatchEvent(new CustomEvent("voice-call:claimed", { detail: conversationId }));
    }
    const answer = () => {
      const pending = callRooms.accept;
      if (pending?.conversationId !== conversationId) return;
      if (Date.now() < pending.until && pending.callId === callRooms.ringing.get(conversationId)?.callId) return void accept();
      callRooms.accept = null;
    };
    const ended = (event: Event) => {
      const { detail } = event as CustomEvent<{ conversationId: string; callId: string }>;
      if (detail.conversationId === conversationId && detail.callId === ringingCall.current && !call.current && !outgoing.current) cleanup();
    };
    answer();
    window.addEventListener("voice-call:accept", answer);
    window.addEventListener("voice-call:ended", ended);
    return () => {
      callRooms.mounted.delete(conversationId);
      window.removeEventListener("voice-call:accept", answer);
      window.removeEventListener("voice-call:ended", ended);
      window.dispatchEvent(new CustomEvent("voice-call:released", { detail: conversationId }));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  useEffect(() => {
    const mine = (data: { conversationId: string }) => data.conversationId === conversationId;
    const enqueue = (step: (active: ActiveCall) => Promise<void>) => {
      const active = call.current;
      if (active) active.queue = active.queue.then(() => step(active)).catch(() => {
        setError("Could not set up the call connection.");
        hangUp("call:end");
      });
    };
    const onIncoming = (data: { conversationId: string; callerName: string; callId: string }) => {
      if (!mine(data)) return;
      ringingCall.current = data.callId;
      setRingingId(data.callId);
      if (outgoing.current) cleanup();
      setCaller(data.callerName);
      const known = callRooms.ringing.get(conversationId);
      const pending = known && known.callId === data.callId ? known : { callerName: data.callerName, callId: data.callId, rang: {}, heardAt: Date.now() };
      callRooms.ringing.set(conversationId, pending);
      setRang(pending.rang);
      setState("ringing");
    };
    const onAccepted = (data: { conversationId: string }) => {
      if (!mine(data)) return;
      setState("connecting");
      enqueue(async ({ pc }) => {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit("call:signal", conversationId, { description: offer });
      });
    };
    const onSignal = (data: { conversationId: string; signal: CallSignal }) => {
      if (!mine(data)) return;
      enqueue(async ({ pc }) => {
        const { description, candidate } = data.signal;
        if (candidate) await pc.addIceCandidate(candidate);
        if (!description) return;
        await pc.setRemoteDescription(description);
        if (description.type !== "offer") return;
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("call:signal", conversationId, { description: answer });
      });
    };
    const onEnded = (data: { conversationId: string; callId: string; reason?: keyof typeof ENDED_REASON }) => {
      if (!mine(data)) return;
      if (!outgoing.current && !call.current && data.callId !== ringingCall.current) return;
      if (outgoing.current && data.reason) setInfo(ENDED_REASON[data.reason]);
      if (callRooms.ringing.get(conversationId)?.callId === data.callId) callRooms.ringing.delete(conversationId);
      cleanup();
    };
    socket.on("call:incoming", onIncoming);
    socket.on("call:accepted", onAccepted);
    socket.on("call:signal", onSignal);
    socket.on("call:ended", onEnded);
    return () => {
      socket.off("call:incoming", onIncoming);
      socket.off("call:accepted", onAccepted);
      socket.off("call:signal", onSignal);
      socket.off("call:ended", onEnded);
      if (outgoing.current || call.current) socket.emit("call:end", conversationId);
      cleanup();
    };
  }, [socket, conversationId, cleanup, hangUp, setError, setInfo]);

  useEffect(() => {
    if (state !== "ringing") return;
    const known = callRooms.ringing.get(conversationId);
    const heardAt = known?.callId === ringingId ? known.heardAt : Date.now();
    const timer = setTimeout(() => {
      if (ringingCall.current !== ringingId) return;
      if (callRooms.ringing.get(conversationId)?.callId === ringingId) callRooms.ringing.delete(conversationId);
      cleanup();
    }, Math.max(0, heardAt + ACCEPT_WINDOW_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [state, ringingId, conversationId, cleanup]);

  useEffect(() => {
    if (state !== "connecting") return;
    const timer = setTimeout(() => {
      setError("Could not connect the call. The network may need a TURN server.");
      hangUp("call:end");
    }, CONNECT_MS);
    return () => clearTimeout(timer);
  }, [state, hangUp, setError]);

  useEffect(() => {
    if (state !== "live") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state]);

  const toggleMute = () => {
    mutedRef.current = !mutedRef.current;
    for (const track of call.current?.stream.getAudioTracks() ?? []) track.enabled = !mutedRef.current;
    setMuted(mutedRef.current);
  };

  return (
    <div className="flex items-center gap-2">
      {state === "idle" && <Button size="sm" variant="outline" onClick={() => void startCall()}><Phone />{" "}{t("Call")}</Button>}
      {state === "ringing" && (
        <div role="alert" className="flex items-center gap-2 text-xs">
          <span>{rich("{caller} is calling", { caller })}</span>
          <Button size="sm" onClick={() => void accept()}><Phone />{" "}{t("Accept")}</Button>
          <Button size="sm" variant="outline" onClick={() => hangUp("call:decline")}><PhoneOff />{" "}{t("Decline")}</Button>
        </div>
      )}
      {(state === "calling" || state === "connecting" || state === "live") && (
        <>
          <span role="timer" className="mono text-xs text-[hsl(var(--foreground-muted))]" aria-live="polite">{state === "live" ? clock(Math.max(0, Math.floor((now - startedAt) / 1000))) : state === "calling" ? t("Calling…") : t("Connecting…")}</span>
          <Button size="icon" variant="outline" className="h-8 w-8" aria-pressed={muted} aria-label={muted ? t("Unmute microphone") : t("Mute microphone")} onClick={toggleMute}>{muted ? <MicOff /> : <Mic />}</Button>
          <Button size="sm" variant="destructive" onClick={() => hangUp("call:end")}><PhoneOff />{" "}{t("End")}</Button>
        </>
      )}
    </div>
  );
}
