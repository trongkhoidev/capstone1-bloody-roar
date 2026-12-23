"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { Phone, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { ACCEPT_WINDOW_MS, callRooms } from "./voice-call";
import { useCallTone } from "./call-tone";
import { useUiPreferences } from "@/lib/ui-preferences";

type Ringing = { conversationId: string; callerName: string; callId: string; rang: { at?: number }; heardAt: number };

export function IncomingCall() {
  const { t, rich } = useUiPreferences();
  const userId = useAuthStore((state) => state.user?.id);
  const router = useRouter();
  const [ringing, setRinging] = useState<Ringing | null>(null);
  const socket = useRef<Socket | null>(null);

  useEffect(() => {
    if (!userId) return;
    const client = io({ withCredentials: true });
    socket.current = client;
    client.on("call:incoming", (data: Omit<Ringing, "rang" | "heardAt">) => {
      const known = callRooms.ringing.get(data.conversationId);
      const { rang, heardAt } = known && known.callId === data.callId ? known : { rang: {}, heardAt: Date.now() };
      callRooms.ringing.set(data.conversationId, { callerName: data.callerName, callId: data.callId, rang, heardAt });
      if (!callRooms.mounted.has(data.conversationId)) setRinging({ ...data, rang, heardAt });
    });
    client.on("call:ended", (data: { conversationId: string; callId: string }) => {
      if (callRooms.accept?.callId === data.callId) callRooms.accept = null;
      if (callRooms.ringing.get(data.conversationId)?.callId === data.callId) callRooms.ringing.delete(data.conversationId);
      window.dispatchEvent(new CustomEvent("voice-call:ended", { detail: data }));
      setRinging((current) => current?.callId === data.callId ? null : current);
    });
    client.on("disconnect", () => {
      callRooms.accept = null;
      callRooms.ringing.clear();
      setRinging(null);
    });
    const claimed = (event: Event) => setRinging((current) => current?.conversationId === (event as CustomEvent<string>).detail ? null : current);
    const released = (event: Event) => {
      const conversationId = (event as CustomEvent<string>).detail;
      const pending = callRooms.ringing.get(conversationId);
      if (pending) setRinging({ conversationId, ...pending });
    };
    window.addEventListener("voice-call:claimed", claimed);
    window.addEventListener("voice-call:released", released);
    return () => {
      window.removeEventListener("voice-call:claimed", claimed);
      window.removeEventListener("voice-call:released", released);
      client.disconnect();
      socket.current = null;
      setRinging(null);
      callRooms.ringing.clear();
      callRooms.accept = null;
    };
  }, [userId]);
  useCallTone(ringing ? "ring" : null, ringing?.rang);

  if (!ringing) return null;
  const accept = () => {
    callRooms.accept = { conversationId: ringing.conversationId, callId: ringing.callId, until: Date.now() + ACCEPT_WINDOW_MS };
    window.dispatchEvent(new Event("voice-call:accept"));
    if (!callRooms.mounted.has(ringing.conversationId)) router.push(`/messages?c=${ringing.conversationId}`);
    setRinging(null);
  };
  const decline = () => {
    socket.current?.emit("call:decline", ringing.conversationId);
    callRooms.ringing.delete(ringing.conversationId);
    if (callRooms.accept?.conversationId === ringing.conversationId) callRooms.accept = null;
    setRinging(null);
  };
  return (
    <div role="alertdialog" aria-label={t("Incoming voice call")} className="fixed bottom-4 right-4 z-50 flex flex-wrap items-center gap-3 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4 text-sm shadow-lg">
      <Phone className="h-4 w-4" aria-hidden />
      <span>{rich("{callerName} is calling", { callerName: ringing.callerName })}</span>
      <Button size="sm" onClick={accept}><Phone />{" "}{t("Accept")}</Button>
      <Button size="sm" variant="outline" onClick={decline}><PhoneOff />{" "}{t("Decline")}</Button>
    </div>
  );
}
