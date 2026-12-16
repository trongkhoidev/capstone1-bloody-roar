import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Socket } from "socket.io-client";

type Handler = (data: unknown) => void;
const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, Handler>() }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit: vi.fn(), on: (event: string, handler: Handler) => handlers.set(event, handler), off: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: { user: { id: string } }) => unknown) => selector({ user: { id: "dev" } }) }));

import { IncomingCall } from "../components/chat/incoming-call";
import { VoiceCall, callRooms } from "../components/chat/voice-call";

const audio = (initial: "running" | "suspended" = "running") => {
  const starts: number[] = [];
  const contexts: { state: string; onstatechange: (() => void) | null }[] = [];
  let resumeBlocked = false;
  class FakeAudioContext {
    state: string = initial;
    onstatechange: (() => void) | null = null;
    currentTime = 0;
    destination = {};
    constructor() { contexts.push(this); }
    createOscillator() { return { frequency: { value: 0 }, connect: <T,>(node: T) => node, start: (at: number) => starts.push(at), stop: vi.fn() }; }
    createGain() { return { gain: { value: 0 }, connect: vi.fn() }; }
    resume() { if (!resumeBlocked) { this.state = "running"; initial = "running"; } return Promise.resolve(); }
    close() { this.state = "closed"; return Promise.resolve(); }
  }
  vi.stubGlobal("AudioContext", FakeAudioContext);
  return { starts, blockResume: (blocked: boolean) => { resumeBlocked = blocked; }, open: () => contexts.filter((context) => context.state !== "closed").length, suspendAll: () => contexts.forEach((context) => { context.state = "suspended"; context.onstatechange?.(); }) };
};
const roomSocket = (grant = false) => {
  const roomHandlers = new Map<string, Handler>();
  const socket = { emit: vi.fn(), on: (event: string, handler: Handler) => roomHandlers.set(event, handler), off: vi.fn() } as unknown as Socket;
  const stream = { getTracks: () => [], getAudioTracks: () => [] };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => grant ? Promise.resolve(stream) : new Promise(() => undefined) } });
  vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
  return { socket, roomHandlers };
};
const incoming = { conversationId: "conv", callerName: "Client Co", callId: "call-1" };

afterEach(() => { cleanup(); handlers.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); callRooms.mounted.clear(); callRooms.accept = null; callRooms.ringing.clear(); });

describe("call tones", () => {
  it("rings the callee every 3 seconds on any page until the caller hangs up", () => {
    vi.useFakeTimers();
    const sound = audio();
    render(<IncomingCall />);
    expect(sound.open()).toBe(0);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sound.starts).toHaveLength(8);
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    expect(sound.open()).toBe(0);
  });

  it("stops ringing on accept and on disconnect", () => {
    const sound = audio();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    expect(sound.open()).toBe(0);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(sound.open()).toBe(1);
    act(() => handlers.get("disconnect")?.(undefined));
    expect(sound.open()).toBe(0);
  });

  it("hands the ring from the banner to the room without playing twice", () => {
    const sound = audio();
    const { socket } = roomSocket();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(sound.open()).toBe(1);
    render(<VoiceCall socket={socket} conversationId="conv" />);
    expect(sound.open()).toBe(1);
  });

  it("rings in the room and stops on decline; the caller hears ringback every 4 seconds until it ends", async () => {
    vi.useFakeTimers();
    const sound = audio();
    const { socket, roomHandlers } = roomSocket(true);
    const view = render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    expect(sound.open()).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /Decline/ }));
    expect(sound.open()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /Call/ }));
    await act(async () => undefined);
    const invited = (socket.emit as ReturnType<typeof vi.fn>).mock.calls.find(([event]) => event === "call:invite")?.[2] as () => void;
    act(() => invited());
    const ringback = sound.starts.length;
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(sound.starts.length - ringback).toBe(1);
    act(() => roomHandlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    expect(sound.open()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /Call/ }));
    view.unmount();
    expect(sound.open()).toBe(0);
  });

  it("keeps ringing on the banner when the callee leaves the room without answering", () => {
    const sound = audio();
    const { socket } = roomSocket();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    const room = render(<VoiceCall socket={socket} conversationId="conv" />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    room.unmount();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Client Co is calling");
    expect(sound.open()).toBe(1);
  });

  it("plays no ringback until the server has sent the invite", async () => {
    const sound = audio();
    const { socket } = roomSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    fireEvent.click(screen.getByRole("button", { name: /Call/ }));
    await act(async () => undefined);
    expect(screen.getByRole("timer")).toHaveTextContent("Calling…");
    expect(sound.starts).toHaveLength(0);
  });

  it("keeps the 3 second ring rhythm when the callee opens the room from the banner", () => {
    vi.useFakeTimers();
    const sound = audio();
    const { socket } = roomSocket();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => {
      vi.advanceTimersByTime(1400);
    });
    render(<VoiceCall socket={socket} conversationId="conv" />);
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1599);
    });
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sound.starts).toHaveLength(8);
  });

  it("rings at once in the room even when the call arrived a moment before", () => {
    vi.useFakeTimers();
    const sound = audio();
    const { socket, roomHandlers } = roomSocket();
    render(<IncomingCall />);
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => {
      vi.advanceTimersByTime(5);
    });
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    expect(sound.starts).toHaveLength(4);
  });

  it("keeps the rhythm from the first real ring after autoplay is unlocked", async () => {
    vi.useFakeTimers();
    const sound = audio("suspended");
    const { socket } = roomSocket();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => {
      vi.advanceTimersByTime(2400);
    });
    await act(async () => {
      fireEvent.pointerDown(window);
    });
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => {
      vi.advanceTimersByTime(2799);
    });
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sound.starts).toHaveLength(8);
  });

  it("keeps the rhythm when the room socket hears the call before the banner and the callee then leaves", () => {
    vi.useFakeTimers();
    const sound = audio();
    const { socket, roomHandlers } = roomSocket();
    render(<IncomingCall />);
    const room = render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    room.unmount();
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sound.starts).toHaveLength(8);
  });

  it("schedules nothing while autoplay is blocked, then rings once per cycle from the first unlock", async () => {
    vi.useFakeTimers();
    const sound = audio("suspended");
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => {
      vi.advanceTimersByTime(2900);
    });
    expect(sound.starts).toHaveLength(0);
    await act(async () => {
      fireEvent.keyDown(window);
      fireEvent.pointerDown(window);
    });
    expect(sound.starts).toHaveLength(4);
    await act(async () => {
      fireEvent.pointerDown(window);
    });
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(sound.starts).toHaveLength(4);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sound.starts).toHaveLength(8);
  });

  it("schedules nothing while the audio is suspended mid-ring", () => {
    vi.useFakeTimers();
    const sound = audio();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(sound.starts).toHaveLength(4);
    sound.suspendAll();
    act(() => {
      vi.advanceTimersByTime(6200);
    });
    expect(sound.starts).toHaveLength(4);
  });

  it("keeps waiting for a gesture when resume leaves a new context suspended, as Safari does", async () => {
    vi.useFakeTimers();
    const sound = audio("suspended");
    sound.blockResume(true);
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    await act(async () => { fireEvent.pointerDown(window); });
    expect(sound.starts).toHaveLength(0);
    sound.blockResume(false);
    await act(async () => { fireEvent.pointerDown(window); });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(sound.starts.length).toBeGreaterThan(0);
  });

  it("rings again after an interruption once the user touches the page", async () => {
    vi.useFakeTimers();
    const sound = audio();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(sound.starts).toHaveLength(4);
    sound.suspendAll();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(sound.starts).toHaveLength(4);
    await act(async () => { fireEvent.pointerDown(window); });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(sound.starts).toHaveLength(8);
  });

  it("rings again when the user touches the page right after an interruption", async () => {
    vi.useFakeTimers();
    const sound = audio();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(sound.starts).toHaveLength(4);
    act(() => { sound.suspendAll(); vi.advanceTimersByTime(500); });
    await act(async () => { fireEvent.pointerDown(window); });
    act(() => { vi.advanceTimersByTime(6000); });
    expect(sound.starts.length).toBeGreaterThan(4);
  });

  it("stops ringing in the room when only the banner socket hears the caller hang up", () => {
    vi.useFakeTimers();
    const sound = audio();
    const { socket, roomHandlers } = roomSocket();
    render(<IncomingCall />);
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    expect(sound.starts).toHaveLength(4);
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    act(() => { vi.advanceTimersByTime(6000); });
    expect(sound.starts).toHaveLength(4);
    expect(sound.open()).toBe(0);
  });

  it("stops ringing in the room once the call expires while both sockets are offline", () => {
    vi.useFakeTimers();
    const sound = audio();
    const { socket, roomHandlers } = roomSocket();
    render(<IncomingCall />);
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    act(() => { handlers.get("disconnect")?.(undefined); roomHandlers.get("disconnect")?.(undefined); });
    act(() => { vi.advanceTimersByTime(50_000); });
    const rung = sound.starts.length;
    act(() => { vi.advanceTimersByTime(6000); });
    expect(sound.starts).toHaveLength(rung);
    expect(sound.open()).toBe(0);
    expect(screen.getByRole("button", { name: /Call/ })).toBeInTheDocument();
  });

  it("does not let the expiry of an old call dismiss a new call that arrives after reconnect", () => {
    vi.useFakeTimers();
    audio();
    const { socket, roomHandlers } = roomSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    act(() => { vi.advanceTimersByTime(30_000); });
    act(() => roomHandlers.get("call:incoming")?.({ ...incoming, callId: "call-2" }));
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(callRooms.ringing.get("conv")?.callId).toBe("call-2");
    expect(screen.getByRole("button", { name: /Accept/ })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(26_000); });
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
  });

  it("ignores a late end of an old call on the banner socket while the room rings a new one", () => {
    audio();
    const { socket, roomHandlers } = roomSocket();
    render(<IncomingCall />);
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.(incoming));
    act(() => roomHandlers.get("call:incoming")?.(incoming));
    act(() => roomHandlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    act(() => roomHandlers.get("call:incoming")?.({ ...incoming, callId: "call-2" }));
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    expect(callRooms.ringing.get("conv")?.callId).toBe("call-2");
    expect(screen.getByRole("button", { name: /Accept/ })).toBeInTheDocument();
  });

  it("forgets a call declined from the banner so opening the room does not ring it again", () => {
    const sound = audio();
    const { socket } = roomSocket();
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    callRooms.accept = { conversationId: "conv", callId: "call-1", until: Date.now() + 10_000 };
    fireEvent.click(screen.getByRole("button", { name: /Decline/ }));
    expect(callRooms.ringing.has("conv")).toBe(false);
    expect(callRooms.accept).toBeNull();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    expect(sound.open()).toBe(0);
  });

  it("still shows the call when the browser cannot create audio", () => {
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("no audio device"); } });
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Client Co is calling");
  });

  it("stays silent where the browser has no Web Audio", () => {
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.(incoming));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
