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

afterEach(() => { cleanup(); handlers.clear(); emit.mockClear(); push.mockClear(); vi.unstubAllGlobals(); callRooms.mounted.clear(); callRooms.accept = null; });
const ring = () => act(() => handlers.get("call:incoming")?.({ conversationId: "conv", callerName: "Client Co" }));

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
    act(() => handlers.get("call:ended")?.({ conversationId: "conv" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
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
    callRooms.accept = { conversationId: "conv", until: Date.now() + 45_000 };
    render(<VoiceCall socket={{ emit: roomEmit, on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    await act(async () => { grant({ getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream); });
    expect(roomEmit).toHaveBeenCalledWith("call:accept", "conv", expect.any(Function));
    expect(callRooms.accept).toBeNull();
  });

  it("forgets an Accept once that call ends, so a later call in the room is not answered by itself", () => {
    render(<IncomingCall />);
    ring();
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    act(() => handlers.get("call:ended")?.({ conversationId: "conv" }));
    expect(callRooms.accept).toBeNull();
  });

  it("does not answer from an Accept that has expired", () => {
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => new Promise(() => undefined)) } });
    const roomEmit = vi.fn();
    callRooms.accept = { conversationId: "conv", until: Date.now() - 1 };
    render(<VoiceCall socket={{ emit: roomEmit, on: vi.fn(), off: vi.fn() } as unknown as Socket} conversationId="conv" />);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(callRooms.accept).toBeNull();
  });
});
