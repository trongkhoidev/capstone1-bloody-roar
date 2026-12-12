export const ucyieldProfile = {
  version: "ucyield-internal-v1" as const,
  dependencies: ["react", "react-test-renderer", "@tanstack/react-query", "vitest"],
  clock: "vitest fake timers",
  renderer: "react-test-renderer",
  seams: ["shadow ledger API", "anchor flow start", "authentication", "verification retry"],
  title: "Internal saved record verification lifecycle",
  body: "return await lifecycle();",
  imports: [{ file: "apps/issuer-dashboard/src/hooks/use-commit-progress.ts", names: ["useCommitProgress"] }],
  requiredFiles: ["apps/issuer-dashboard/src/hooks/use-commit-progress.ts", "apps/issuer-dashboard/src/helpers/commit/default-commit-mode.ts", "apps/issuer-dashboard/src/helpers/records/verification-failure.ts"],
};

export function ucyieldHarness() {
  return {
    expression: "await brScenario()",
    imports: `import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { useCommitProgress } from "@/hooks/use-commit-progress";

const state = vi.hoisted(() => { vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} }); return ({ load: vi.fn(), start: vi.fn(), query: vi.fn(), retry: vi.fn() }); });
vi.mock("@ucyield/contracts", () => ({ AnchorPlanQuerySchema: { parse: (input: unknown) => input } }));
vi.mock("@/api/anchor", () => ({ anchorKeys: {}, getAnchorPlan: vi.fn() }));
vi.mock("@/api/shadow-ledger", () => ({
  getShadowLedgerCommitment: state.load,
  shadowLedgerKeys: { commitments: () => ["commitments"] },
}));
vi.mock("@/hooks/mutations/use-commit-offchain", () => ({ useCommitOffchain: () => ({}) }));
vi.mock("@/hooks/queries/use-anchor", () => ({ useAnchorPlan: () => ({}), useAnchorBatch: () => ({}) }));
vi.mock("@/hooks/queries/use-org-plan", () => ({ useOrgPlan: () => ({}) }));
vi.mock("@/hooks/queries/use-query", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return { useQuery: (options: Parameters<typeof useQuery>[0]) => {
    state.query(options);
    return useQuery(options);
  } };
});
vi.mock("@/hooks/queries/use-query-client", async () => ({
  useQueryClient: (await import("@tanstack/react-query")).useQueryClient,
}));
vi.mock("@/hooks/shadow-ledger/use-retry-verification", () => ({ useRetryVerification: () => ({ mutateAsync: state.retry }) }));
vi.mock("@/hooks/use-anchor-flow", () => ({ useAnchorFlow: () => ({ start: state.start }) }));
vi.mock("@/hooks/use-api-error-message", () => ({ useApiErrorMessage: () => String }));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: "user", role: "IssuerAdmin" } }),
}));

async function brScenario() {
  state.load.mockReset(); state.start.mockReset(); state.query.mockReset(); state.retry.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const target = { recordId: "record", plantId: "plant", plantName: "Plant", recordType: "operations",
    periods: ["2026-09"], recordRoot: "0x01", timezone: "UTC", saved: true } as const;
  const pending = { timeline: { offchainVerified: { state: "pending" }, onchainVerified: { state: "not_started" },
    anchored: { state: "not_started" } } };
  state.load.mockResolvedValue(pending);
  let renderer: ReactTestRenderer | undefined;
  let progress!: ReturnType<typeof useCommitProgress>;
  function Screen() {
    progress = useCommitProgress(target, "internal");
    return null;
  }
  try {
    await act(async () => {
      renderer = create(createElement(QueryClientProvider, { client }, createElement(Screen)));
    });
    await act(() => progress.begin());
    await act(async () => vi.advanceTimersByTimeAsync(59_999));
    const before = { phase: progress.phase, notice: progress.notice };
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const query = state.query.mock.lastCall?.[0];
    const atDeadline = { phase: progress.phase, notice: progress.notice, polling: query?.enabled && query?.refetchInterval === 2000 };
    state.load.mockResolvedValue({ timeline: { ...pending.timeline, offchainVerified: { state: "done" } } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
      await vi.advanceTimersByTimeAsync(1);
    });
    const completed = { phase: progress.phase, notice: progress.notice };
    await act(async () => renderer?.unmount());
    client.clear();
    state.load.mockResolvedValue({ ...pending, timelineAttention: "failed" });
    await act(async () => { renderer = create(createElement(QueryClientProvider, { client }, createElement(Screen))); });
    await act(() => progress.begin());
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const failed = { phase: progress.phase, notice: progress.notice };
    state.load.mockResolvedValue(pending);
    await act(() => progress.begin());
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const retried = { phase: progress.phase, notice: progress.notice, retries: state.retry.mock.calls.length };
    await act(async () => renderer?.unmount());
    client.clear();
    const requests = state.load.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(62_000));
    return { before, atDeadline, completed, failed, retried, afterUnmountRequests: state.load.mock.calls.length - requests, transactions: state.start.mock.calls.length };
  } finally {
    await act(async () => renderer?.unmount());
    client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
}
`,
  };
}
