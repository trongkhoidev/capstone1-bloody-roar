import { queryOptions } from "@tanstack/react-query";
import { graphqlRequest } from "@/lib/graphql-client";

const DASHBOARD_QUERY = `query Dashboard {
  userStats { postedTasks workingTasks completedTasks applications completedPayouts }
  myIssues(first: 50) {
    id title status category bountyAmount { formatted } updatedAt expiresAt developerId clientId token { symbol decimals }
    escrow { deliveryHash deliveryDeadline reviewDeadline settlementProposer clientAmountRaw developerAmountRaw }
    reservation { status expiresAt }
    ownerApplications { status }
    viewerSubmissions { status reviewNotes }
  }
  myApplications { id status createdAt issue { id title status bountyAmount { formatted } token { symbol } client { name } reservation { status expiresAt } } }
}`;
const DISPUTES_QUERY = `query DashboardDisputes { myIssues(first: 50) { id viewerCapabilities { canSubmitEvidence canChallengeRuling canFinalizeRuling canFinalizeArbiterTimeoutSplit } } }`;
const CLAIMABLE_QUERY = `query MyClaimable { myClaimable { amountRaw autoClaimPending } }`;

type Reservation = { status: string; expiresAt: string } | null;
type DashboardResponse = {
  userStats: { postedTasks: number; workingTasks: number; completedTasks: number; applications: number; completedPayouts: number };
  myIssues: Array<{
    id: string; title: string; status: string; category: string; bountyAmount: { formatted: string };
    updatedAt: string; expiresAt?: string | null; developerId?: string | null; clientId: string; token: { symbol: string; decimals: number };
    escrow?: { deliveryHash: string | null; deliveryDeadline: string; reviewDeadline: string; settlementProposer: string | null; clientAmountRaw: string | null; developerAmountRaw: string | null } | null;
    reservation?: Reservation; ownerApplications?: { status: string }[]; viewerSubmissions?: { status: string; reviewNotes: string | null }[];
  }>;
  myApplications: Array<{
    id: string; status: string; createdAt: string;
    issue: { id: string; title: string; status: string; bountyAmount: { formatted: string }; token: { symbol: string }; client: { name?: string | null }; reservation?: Reservation };
  }>;
};
export type WorkItem = Omit<DashboardResponse["myIssues"][number], "bountyAmount"> & { bountyAmount: number };
export type DisputeRights = { canSubmitEvidence: boolean; canChallengeRuling: boolean; canFinalizeRuling: boolean; canFinalizeArbiterTimeoutSplit: boolean };

export const dashboardQueryOptions = (userId: string | undefined) => queryOptions({
  queryKey: ["dashboard", userId],
  enabled: Boolean(userId),
  staleTime: 15_000,
  retry: false,
  queryFn: ({ signal }) => graphqlRequest<DashboardResponse>(DASHBOARD_QUERY, {}, signal),
  select: (result) => ({
    userStats: result.userStats,
    myIssues: result.myIssues.map((task): WorkItem => ({ ...task, bountyAmount: Number(task.bountyAmount.formatted) })),
    myApplications: result.myApplications.map((application) => ({ ...application, issue: { ...application.issue, bountyAmount: Number(application.issue.bountyAmount.formatted) } })),
  }),
});

export const disputeRightsQueryOptions = (userId: string | undefined, enabled: boolean) => queryOptions({
  queryKey: ["dashboard", userId, "disputes"],
  enabled,
  retry: false,
  queryFn: ({ signal }) => graphqlRequest<{ myIssues: Array<{ id: string; viewerCapabilities: DisputeRights }> }>(DISPUTES_QUERY, {}, signal),
  select: (result) => Object.fromEntries(result.myIssues.map((task) => [task.id, task.viewerCapabilities])),
});

export const claimableQueryOptions = (userId: string | undefined) => queryOptions({
  queryKey: ["claimable", userId],
  enabled: Boolean(userId),
  retry: false,
  queryFn: ({ signal }) => graphqlRequest<{ myClaimable: Array<{ amountRaw: string; autoClaimPending: boolean }> }>(CLAIMABLE_QUERY, {}, signal),
  select: ({ myClaimable }) => ({ raw: myClaimable.reduce((sum, row) => sum + BigInt(row.amountRaw), 0n), pending: myClaimable.some((row) => row.autoClaimPending) }),
});
