import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Socket } from "socket.io-client";
import { VoiceCall, callRooms } from "../components/chat/voice-call";
import { useToastStore } from "../lib/toast";

type Handler = (data: unknown) => void;
const fakeSocket = () => {
  const handlers = new Map<string, Handler>();
  const emit = vi.fn();
  const socket = { emit, on: (event: string, handler: Handler) => handlers.set(event, handler), off: vi.fn() } as unknown as Socket;
  return { socket, emit, handlers };
};
const microphone = () => {
  const stop = vi.fn();
  const track = { stop, enabled: true };
  let grant: (stream: MediaStream) => void = () => undefined;
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => new Promise<MediaStream>((resolve) => { grant = resolve; }) } });
  return { stop, track, stream, grant: (value: MediaStream) => grant(value) };
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); callRooms.ringing.clear(); });

describe("voice call", () => {
  it("releases the microphone granted after the user left the room", async () => {
    const mic = microphone();
    const { socket, emit } = fakeSocket();
    const view = render(<VoiceCall socket={socket} conversationId="conv" />);
    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    view.unmount();
    await act(async () => { mic.grant(mic.stream); });
    expect(mic.stop).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith("call:invite", "conv", expect.anything());
  });

  it("ends a call that never connects so the room is no longer busy", async () => {
    vi.useFakeTimers();
    const mic = microphone();
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    const { socket, emit, handlers } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client" }));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    await act(async () => { mic.grant(mic.stream); });
    expect(screen.getByRole("timer")).toHaveTextContent("Connecting…");
    act(() => { vi.advanceTimersByTime(45_000); });
    expect(emit).toHaveBeenCalledWith("call:end", "conv");
    expect(mic.stop).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Call" })).toBeInTheDocument();
  });

  it("keeps the microphone muted when mute was pressed before access was granted", async () => {
    const mic = microphone();
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    const { socket, handlers } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client" }));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
    await act(async () => { mic.grant(mic.stream); });
    expect(screen.getByRole("button", { name: "Unmute microphone" })).toHaveAttribute("aria-pressed", "true");
    expect(mic.track.enabled).toBe(false);
  });

  it("does not decline a new call when access for an ended call arrives late", async () => {
    const mic = microphone();
    const { socket, emit, handlers } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client", callId: "call-1" }));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client", callId: "call-2" }));
    await act(async () => { mic.grant(mic.stream); });
    expect(emit).not.toHaveBeenCalledWith("call:decline", "conv");
    expect(mic.stop).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Accept/ })).toBeInTheDocument();
  });

  it("answers the other side when both press Call while the microphone is still being granted", async () => {
    const mic = microphone();
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    const { socket, emit, handlers } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client" }));
    await act(async () => { mic.grant(mic.stream); });
    expect(mic.stop).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith("call:invite", "conv", expect.anything());
    expect(screen.getByRole("button", { name: /Accept/ })).toBeInTheDocument();
  });

  it("keeps ringing when the server refuses our own invite because the other side called first", async () => {
    const mic = microphone();
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    const { socket, emit, handlers } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    await act(async () => { mic.grant(mic.stream); });
    const refuse = emit.mock.calls.find(([event]) => event === "call:invite")?.[2] as (error?: string) => void;
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client" }));
    expect(mic.stop).toHaveBeenCalled();
    act(() => refuse("You are already in a call"));
    expect(screen.getByRole("button", { name: /Accept/ })).toBeInTheDocument();
  });

  it("ends the call on the server when the call controls leave the page", async () => {
    const mic = microphone();
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    const { socket, emit, handlers } = fakeSocket();
    const view = render(<VoiceCall socket={socket} conversationId="conv" />);
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client" }));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    await act(async () => { mic.grant(mic.stream); });
    view.unmount();
    expect(emit).toHaveBeenCalledWith("call:end", "conv");
    expect(mic.stop).toHaveBeenCalled();
  });

  it("releases the microphone when the call connection cannot be created", async () => {
    const mic = microphone();
    vi.stubGlobal("RTCPeerConnection", class { constructor() { throw new Error("bad ICE server"); } });
    const { socket, emit } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    await act(async () => { mic.grant(mic.stream); });
    expect(mic.stop).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith("call:invite", "conv", expect.anything());
    expect(screen.getByRole("button", { name: "Call" })).toBeInTheDocument();
  });

  it("reports the moment media connects and tells the caller the call was declined", async () => {
    const mic = microphone();
    const peers: Array<{ connectionState: string; onconnectionstatechange: () => void }> = [];
    vi.stubGlobal("RTCPeerConnection", class { connectionState = "new"; onconnectionstatechange = () => undefined; constructor() { peers.push(this); } addTrack() {} close() {} });
    const { socket, emit, handlers } = fakeSocket();
    render(<VoiceCall socket={socket} conversationId="conv" />);
    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    await act(async () => { mic.grant(mic.stream); });
    act(() => { peers[0]!.connectionState = "connected"; peers[0]!.onconnectionstatechange(); });
    expect(emit).toHaveBeenCalledWith("call:connected", "conv");
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1", reason: "declined" }));
    expect(useToastStore.getState().items.map((item) => item.message)).toContain("The other party declined the call.");
  });
});
