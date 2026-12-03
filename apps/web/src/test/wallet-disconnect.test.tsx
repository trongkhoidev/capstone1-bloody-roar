import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Providers } from "../app/providers";
import { ConnectModal } from "../components/auth/connect-modal";
import { useAuthStore, type AuthUser } from "../lib/store/use-auth-store";
import { setWalletKind } from "../lib/web3/wallet-kind";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/" }));
vi.mock("../lib/api-client", () => ({ apiClient: { post: async () => ({}), get: async () => ({ data: { user: null } }) }, getApiErrorMessage: () => "" }));
vi.mock("../lib/web3/in-app", () => ({ disconnectInApp: async () => undefined }));

const user = { id: "u", walletAddress: "0x1", role: "DEVELOPER", name: "Bob" } as AuthUser;
const Who = () => <p>{useAuthStore((state) => state.user?.name) ?? "guest"}</p>;

afterEach(() => { vi.unstubAllGlobals(); setWalletKind(null); });

function signIn() {
  const handlers = new Set<(accounts: string[]) => void>();
  vi.stubGlobal("ethereum", { on: (_: string, fn: (accounts: string[]) => void) => handlers.add(fn), removeListener: (_: string, fn: (accounts: string[]) => void) => handlers.delete(fn) });
  const view = render(<Providers initialUser={user}><Who /></Providers>);
  return { ...view, handlers, emit: (accounts: string[]) => act(() => { handlers.forEach((fn) => fn(accounts)); }) };
}

it("signs out when the wallet disconnects every account", () => {
  const { emit } = signIn();
  emit([]);
  expect(screen.getByText("guest")).toBeInTheDocument();
});

it("keeps the session when accounts remain, and stops listening on unmount", () => {
  const { emit, handlers, unmount } = signIn();
  emit(["0x2"]);
  expect(screen.getByText("Bob")).toBeInTheDocument();
  unmount();
  expect(handlers.size).toBe(0);
});

it("keeps a Google session when the browser wallet disconnects", () => {
  setWalletKind("in-app");
  const { emit } = signIn();
  emit([]);
  expect(screen.getByText("Bob")).toBeInTheDocument();
});

it("closes the connect dialog on Escape wherever the focus is", () => {
  const onClose = vi.fn();
  render(<ConnectModal isOpen onClose={onClose} />);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});
