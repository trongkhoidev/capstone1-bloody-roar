import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Socket } from "socket.io-client";

type Handler = (data: unknown) => void;
const { handlers, emit, push } = vi.hoisted(() => ({ handlers: new Map<string, Handler>(), emit: vi.fn(), push: vi.fn() }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit, on: (event: string, handler: Handler) => handlers.set(event, handler), off: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: { user: { id: string } }) => unknown) => selector({ user: { id: "dev" } }) }));

import { IncomingCall } from "../components/chat/incoming-call";
import { VoiceCall, callRooms } from "../components/chat/voice-call";

afterEach(() => { cleanup(); handlers.clear(); emit.mockClear(); push.mockClear(); vi.unstubAllGlobals(); callRooms.mounted.clear(); callRooms.accept = null; callRooms.ringing.clear(); });
const ring = () => act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client Co", callId: "call-1" }));

describe("incoming call anywhere in the app", () => {
  it("rings on any page and opens the room to answer", () => {
    render(<IncomingCall />);
    ring();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Client Co is calling");
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    expect(push).toHaveBeenCalledWith("/messages?c=conv");
    expect(callRooms.accept?.conversationId).toBe("conv");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("declines without leaving the page and hides when the caller hangs up", () => {
    render(<IncomingCall />);
    ring();
    fireEvent.click(screen.getByRole("button", { name: /Decline/ }));
    expect(emit).toHaveBeenCalledWith("call:decline", "conv");
    ring();
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("answers in place without leaving the page when the room opened while it was ringing", () => {
    render(<IncomingCall />);
    ring();
    callRooms.mounted.add("conv");
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    expect(push).not.toHaveBeenCalled();
    expect(callRooms.accept?.conversationId).toBe("conv");
  });

  it("shows the ringing call in a room that finished loading after the call started", () => {
    render(<IncomingCall />);
    ring();
    render(<VoiceCall socket={{ emit: vi.fn(), on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Client Co is calling");
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    cleanup();
    render(<VoiceCall socket={{ emit: vi.fn(), on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the banner once the room shows the ringing call and opens the microphone only once", async () => {
    const getUserMedia = vi.fn(() => new Promise<MediaStream>(() => undefined));
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    render(<IncomingCall />);
    ring();
    render(<VoiceCall socket={{ emit: vi.fn(), on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Accept/ })).toHaveLength(1);
    act(() => { window.dispatchEvent(new Event("voice-call:accept")); });
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    callRooms.accept = { conversationId: "conv", callId: "call-1", until: Date.now() + 45_000 };
    act(() => { window.dispatchEvent(new Event("voice-call:accept")); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when that room is already open", () => {
    callRooms.mounted.add("conv");
    render(<IncomingCall />);
    ring();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("answers as soon as the room opens after Accept", async () => {
    let grant: (stream: MediaStream) => void = () => undefined;
    const track = { stop: vi.fn(), enabled: true };
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => new Promise<MediaStream>((resolve) => { grant = resolve; }) } });
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    const roomEmit = vi.fn();
    callRooms.ringing.set("conv", { callerName: "Client Co", callId: "call-1", rang: {}, heardAt: Date.now() });
    callRooms.accept = { conversationId: "conv", callId: "call-1", until: Date.now() + 45_000 };
    render(<VoiceCall socket={{ emit: roomEmit, on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    await act(async () => { grant({ getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream); });
    expect(roomEmit).toHaveBeenCalledWith("call:accept", "conv", "call-1", expect.any(Function));
    expect(callRooms.accept).toBeNull();
  });

  it("answers after Accept from the banner when the room mounts under Strict Mode (US-174 review)", async () => {
    const track = { stop: vi.fn(), enabled: true };
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] })) } });
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    render(<IncomingCall />);
    ring();
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    const roomEmit = vi.fn();
    await act(async () => { render(<React.StrictMode><VoiceCall socket={{ emit: roomEmit, on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" /></React.StrictMode>); });
    expect(roomEmit.mock.calls.filter(([event]) => event === "call:accept")).toEqual([["call:accept", "conv", "call-1", expect.any(Function)]]);
    expect(callRooms.accept).toBeNull();
  });

  it("forgets an Accept once that call ends, so a later call in the room is not answered by itself", () => {
    render(<IncomingCall />);
    ring();
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    act(() => handlers.get("call:ended")?.({ conversationId: "conv", callId: "call-1" }));
    expect(callRooms.accept).toBeNull();
  });

  it("does not answer a new call from an Accept given to an earlier one (US-174 review)", async () => {
    const track = { stop: vi.fn(), enabled: true };
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] })) } });
    vi.stubGlobal("RTCPeerConnection", class { addTrack() {} close() {} });
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client Co", callId: "call-a" }));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client Co", callId: "call-b" }));
    const roomEmit = vi.fn();
    await act(async () => { render(<VoiceCall socket={{ emit: roomEmit, on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />); });
    expect(roomEmit.mock.calls.map(([event]) => event)).not.toContain("call:accept");
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Client Co is calling");
  });

  it("forgets a pending Accept when the connection drops (US-174 review)", () => {
    render(<IncomingCall />);
    act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client Co", callId: "call-a" }));
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    act(() => handlers.get("disconnect")?.("transport close"));
    expect(callRooms.accept).toBeNull();
  });

  it("drops a ringing banner when the connection drops, so a call that ended offline is not shown (US-174 review)", () => {
    render(<IncomingCall />);
    ring();
    act(() => handlers.get("disconnect")?.("transport close"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(callRooms.ringing.size).toBe(0);
  });

  it("does not answer from an Accept that has expired", () => {
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => new Promise(() => undefined)) } });
    const roomEmit = vi.fn();
    callRooms.ringing.set("conv", { callerName: "Client Co", callId: "call-1", rang: {}, heardAt: Date.now() });
    callRooms.accept = { conversationId: "conv", callId: "call-1", until: Date.now() - 1 };
    render(<VoiceCall socket={{ emit: roomEmit, on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(callRooms.accept).toBeNull();
  });
});
