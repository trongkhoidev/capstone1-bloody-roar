"use client";

import { useToastState } from "@/lib/toast";
import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import Link from "next/link";
import { DescriptionMarkdown } from "@/components/ui/description-markdown";
import { useRouter } from "next/navigation";
import { CATEGORY_LABELS, issueStatus } from "@/lib/issue-status";
import { canWriteIssueChat } from "@/lib/chat-access";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, ArrowLeft, ScanSearch, Eye, MessageSquare, Ellipsis, ShieldCheck, Users, ExternalLink, Clock, RotateCw, Save, Pencil, GitBranch, CircleX, FileText, Package, Lock, X, UserCheck, UserX, PackageCheck, Send, PencilLine, HandCoins, FileUp, Star, ClipboardCheck, Undo2, Flag, Handshake, CircleCheck, TriangleAlert, Gavel, Split, Wallet, type LucideIcon } from "lucide-react";
import { GraphQLRequestError, graphqlRequest } from "@/lib/graphql-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { IssueChatRoom as ChatRoom } from "@/components/chat/chat-room";
import { SourcePanel, type Source } from "@/components/issues/source-panel";
import { TestRunPanel } from "@/components/issues/test-run-panel";
import { TransactionStatus } from "@/components/escrow/transaction-status";
import { TestCasePanel } from "@/components/issues/test-case-panel";
import { EscrowDeadlines } from "@/components/issues/escrow-deadlines";
import { ConfirmDialog, type Confirmation } from "@/components/ui/confirm-dialog";
import { BountyProgress } from "@/components/issues/bounty-progress";
import { IssueComments } from "@/components/marketplace/issue-comments";
import { Button } from "@/components/ui/button";
import { ImageZoom } from "@/components/ui/image-zoom";
import { Avatar } from "@/components/ui/avatar";
import { FormField } from "@/components/ui/form-field";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { useUiPreferences } from "@/lib/ui-preferences";
import { MarketplaceEmpty } from "./marketplace-empty";
import type { IssueItem } from "./issue-card";
import { uploadFile } from "@/lib/upload";
import { bpsOf, depositTotal, formatTokenAmount, splitPayout } from "@bloody-roar/shared/money";
import { PLATFORM_FEE_BPS, REUSE_PRICE_BPS } from "@bloody-roar/shared/constants";
import type * as SendPrepared from "@/lib/web3/send-prepared";
import type * as FundingIntent from "@/lib/web3/funding-intent";

const sendPreparedCalls: typeof SendPrepared.sendPreparedCalls = async (...args) => (await import("@/lib/web3/send-prepared")).sendPreparedCalls(...args);
const signFundingIntent: typeof FundingIntent.signFundingIntent = async (...args) => (await import("@/lib/web3/funding-intent")).signFundingIntent(...args);

// Date input value (YYYY-MM-DD) seven days out; the contract deadline is the end of that day in UTC.
const defaultDeliveryDeadline = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

const UNREAD_QUERY = `query UnreadMessages($issueId: String!) { unreadMessageCount(issueId: $issueId) }`;
const UNREAD_DISCUSSION = `query UnreadDiscussion($issueId: ID!) { unreadNotificationIds(discussionIssueId: $issueId) }`;
const MARK_DISCUSSION_READ = `mutation MarkDiscussionRead($ids: [String!]!) { markAllNotificationsRead(ids: $ids) }`;

const ISSUE_QUERY = `
  query IssueDetail($id: ID!, $initial: Boolean! = false, $includeApplications: Boolean! = false) {
    issue(id: $id) {
      id title description category status githubRepo bountyAmount { formatted raw decimals } requiredSkills difficulty timeEstimate
      expiresAt viewCount applicationCount commentCount createdAt clientId developerId noExecutableTests
      escrow { amountRaw deliveryDeadline reviewDeadline deliveryHash resolutionKind settlementClientBps rulingClientBps clientAmountRaw developerAmountRaw }
      reservation @include(if: $initial) { id status amountRaw expiresAt }
      ownerApplications @include(if: $includeApplications) {
        id status message createdAt reuseOfIssueId
        developer { id name avatar walletAddress reputationScore disputesLost isGithubVerified skills }
      }
      viewerApplication @include(if: $includeApplications) { id status message }
      viewerSubmissions @include(if: $initial) {
        id status onChain deliveryHash description pullRequestUrl patchUrl submittedAt reviewedAt reviewNotes developer { name walletAddress }
      }
      token { symbol name }
      attachments { id fileName fileUrl fileMime }
      client { id name avatar walletAddress reputationScore isGithubVerified }
      developer { id name avatar walletAddress reputationScore isGithubVerified }
    }
  }
`;

const ACTIONS_QUERY = `
  query IssueActions($id: ID!) {
    issue(id: $id) {
      viewerCapabilities { canApply canSelect canFund canSubmit canRelease canRequestChanges canDispute canProposeSettlement canRevokeSettlement canAcceptSettlement canSubmitEvidence canChallengeRuling canFinalizeRuling canFinalizeArbiterTimeoutSplit canClaimMissedDeliveryRefund canClaimReviewTimeout similarFixIssueId canDeclineReuseOffer reuseOfferUntil }
      escrow { availableActions { action enabledAt reasonDisabled } }
    }
  }
`;

const APPLY_MUTATION = `mutation Apply($input: ApplyToIssueInput!) { applyToIssue(input: $input) { id status } }`;
const WITHDRAW_APPLICATION = `mutation WithdrawApp($id: ID!) { withdrawApplication(id: $id) { id status } }`;
const REJECT_APPLICATION = `mutation RejectApp($id: ID!) { rejectApplication(id: $id) { id status } }`;
const DECLINE_REUSE_OFFER = `mutation DeclineReuseOffer($issueId: ID!) { declineReuseOffer(issueId: $issueId) }`;
const UPDATE_ISSUE = `mutation UpdateIssue($input: UpdateIssueInput!) { updateIssue(input: $input) { id title description category status bountyAmount { formatted } } }`;
const SELECT_DEVELOPER = `mutation SelectDeveloper($issue: ID!, $application: ID!, $deadline: String!) { selectDeveloper(issueId: $issue, applicationId: $application, deliveryDeadline: $deadline) { id status escrowKey termsHash amountRaw deliveryDeadline expiresAt } }`;
const RESERVATION_QUERY = `query Reservation($issueId: ID!) { reservation(issueId: $issueId) { id status chainId contractAddress tokenAddress escrowKey termsHash amountRaw deliveryDeadline clientWallet developerWallet } }`;
const SUBMIT_FUNDING_INTENT = `mutation FundingIntent($id: ID!, $signature: String!, $nonce: String!, $expiry: String!) { submitFundingIntent(reservationId: $id, signature: $signature, nonce: $nonce, intentExpiry: $expiry) { id } }`;
const PREPARE_DEPOSIT = `mutation PrepareDeposit($id: ID!) { prepareEscrowDeposit(reservationId: $id) { steps { intentId method contractAddress data value } } }`;
const CANCEL_RESERVATION = `mutation CancelReservation($id: ID!) { cancelReservation(reservationId: $id) { id status } }`;
const RECORD_TX = `mutation RecordTx($id: ID!, $hash: String!) { recordTransactionSubmitted(intentId: $id, txHash: $hash) { id } }`;
const CREATE_DRAFT = `mutation CreateDraft($issue: ID!, $submission: ID, $description: String!, $pullRequestUrl: String, $commitSha: String, $files: [ID!]) { createSubmissionDraft(issueId: $issue, submissionId: $submission, description: $description, pullRequestUrl: $pullRequestUrl, commitSha: $commitSha, attachmentIds: $files) { id } }`;
const PREPARE_SUBMIT = `mutation PrepareSubmit($id: ID!) { prepareSubmitWork(submissionId: $id) { intentId method contractAddress data value expiresAt } }`;
const PREPARE_RELEASE = `mutation PrepareRelease($id: ID!, $deliveryHash: String!) { prepareReleaseFunds(issueId: $id, deliveryHash: $deliveryHash) { intentId method contractAddress data value } }`;
const REQUEST_CHANGES = `mutation RequestChanges($id: ID!, $notes: String!) { requestChanges(submissionId: $id, notes: $notes) { changesRequested } }`;
type ChatEvidence = { id: string; content: string; senderId: string; createdAt: string; type: string };
const EVIDENCE_CHAT = `query EvidenceChat($issue: String!, $after: String) {
  messages(issueId: $issue, first: 50, after: $after) {
    edges { node { id content senderId createdAt type } }
    pageInfo { hasNextPage startCursor }
  }
}`;
const CREATE_EVIDENCE = `mutation CreateEvidence($issue: ID!, $statement: String!, $files: [ID!], $chat: EvidenceChatRangeInput) { createEvidenceManifest(issueId: $issue, statement: $statement, attachmentIds: $files, chatRange: $chat) { id } }`;
const SUBMIT_COUNTERPARTY = `mutation PrepareCounterparty($issue: ID!, $manifest: ID!) { prepareSubmitCounterpartyEvidence(issueId: $issue, manifestId: $manifest) { intentId method contractAddress data value } }`;
const SUBMIT_REVIEW = `mutation SubmitReview($issue: ID!, $rating: Int!, $comment: String) { submitReview(issueId: $issue, rating: $rating, comment: $comment) { id } }`;
// Escrow actions the server allows for this viewer. Each row names the capability flag, the prepare mutation, and its arguments.
const ESCROW_ACTIONS: Array<{ action: string; flag: keyof ViewerCapabilities; label: string; icon: LucideIcon; mutation: string; field: string; needsPercent?: boolean }> = [
  { action: "revokeSettlement", flag: "canRevokeSettlement", label: "Revoke settlement", icon: Undo2, mutation: "mutation($issue: ID!) { prepareRevokeSettlement(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareRevokeSettlement" },
  { action: "acceptSettlement", flag: "canAcceptSettlement", label: "Accept settlement", icon: CircleCheck, mutation: "mutation($issue: ID!) { prepareAcceptSettlement(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareAcceptSettlement" },
  { action: "challengeRuling", flag: "canChallengeRuling", label: "Challenge ruling", icon: TriangleAlert, mutation: "mutation($issue: ID!) { prepareChallengeRuling(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareChallengeRuling" },
  { action: "finalizeRuling", flag: "canFinalizeRuling", label: "Finalize ruling", icon: Gavel, mutation: "mutation($issue: ID!) { prepareFinalizeRuling(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareFinalizeRuling" },
  { action: "finalizeArbiterTimeoutSplit", flag: "canFinalizeArbiterTimeoutSplit", label: "Split after arbiter timeout", icon: Split, mutation: "mutation($issue: ID!) { prepareFinalizeArbiterTimeoutSplit(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareFinalizeArbiterTimeoutSplit" },
  { action: "claimMissedDeliveryRefund", flag: "canClaimMissedDeliveryRefund", label: "Claim missed-delivery refund", icon: Wallet, mutation: "mutation($issue: ID!) { prepareClaimMissedDeliveryRefund(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareClaimMissedDeliveryRefund" },
  { action: "claimReviewTimeout", flag: "canClaimReviewTimeout", label: "Claim review timeout", icon: Wallet, mutation: "mutation($issue: ID!) { prepareClaimReviewTimeout(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareClaimReviewTimeout" },
  { action: "proposeSettlement", flag: "canProposeSettlement", label: "Propose settlement", icon: Handshake, mutation: "mutation($issue: ID!, $bps: Int!) { prepareProposeSettlement(issueId: $issue, clientBps: $bps) { intentId method contractAddress data value } }", field: "prepareProposeSettlement", needsPercent: true },
];
const PREPARE_RAISE_DISPUTE = `mutation PrepareRaise($issue: ID!, $manifest: ID!) { prepareRaiseDispute(issueId: $issue, manifestId: $manifest) { intentId method contractAddress data value } }`;
const CANCEL_MUTATION = `mutation Cancel($id: ID!) { cancelIssue(id: $id) { id status } }`;
const SUBMISSIONS_QUERY = `query TaskSubmissions($issueId: String!) { submissions(issueId: $issueId) { id status onChain deliveryHash description pullRequestUrl patchUrl submittedAt reviewedAt reviewNotes developer { name walletAddress } } }`;

const recordView = (id: string) =>
  graphqlRequest("mutation RecordIssueView($id: ID!) { recordIssueView(issueId: $id) }", { id }).catch(() => undefined);

type PreparedStep = { intentId: string; method: string; contractAddress: string; data: string; value: string; expiresAt?: string };

const DETAIL_TABS = ["overview", "delivery", "chat", "escrow"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

type ReservationRow = { id: string; status: string; chainId: number; contractAddress: string; tokenAddress: string; escrowKey: string; termsHash: string; amountRaw: string; deliveryDeadline: string; clientWallet: string; developerWallet: string };

type ViewerCapabilities = { canApply?: boolean; canSelect: boolean; canFund: boolean; canSubmit: boolean; canRelease: boolean; canRequestChanges: boolean; canDispute: boolean; canProposeSettlement: boolean; canRevokeSettlement: boolean; canAcceptSettlement: boolean; canSubmitEvidence: boolean; canChallengeRuling: boolean; canFinalizeRuling: boolean; canFinalizeArbiterTimeoutSplit: boolean; canClaimMissedDeliveryRefund: boolean; canClaimReviewTimeout: boolean; similarFixIssueId?: string | null; canDeclineReuseOffer?: boolean; reuseOfferUntil?: string | null };
type IssueDetail = IssueItem & { commentCount: number; noExecutableTests: boolean; githubRepo?: string | null; bountyRaw: string; bountyDecimals: number; clientId: string; developerId?: string | null; developer?: IssueItem["client"] | null; viewerCapabilities?: ViewerCapabilities | null; escrow?: { amountRaw?: string; deliveryDeadline?: string; reviewDeadline?: string; deliveryHash?: string | null; resolutionKind?: string; settlementClientBps?: number | null; rulingClientBps?: number | null; clientAmountRaw?: string | null; developerAmountRaw?: string | null; availableActions?: Array<{ action: string; enabledAt?: string | null; reasonDisabled: string | null }> } | null };
type Application = { id: string; status: string; message?: string | null; createdAt: string; reuseOfIssueId?: string | null; developer: IssueItem["client"] & { skills?: string[]; disputesLost?: number } };

type DetailResponse = { issue: (Omit<IssueDetail, "bountyAmount" | "bountyRaw" | "bountyDecimals"> & {
  bountyAmount: { formatted: string; raw: string; decimals: number };
  reservation?: (Pick<ReservationRow, "id" | "status"> & { amountRaw?: string; expiresAt?: string }) | null;
  ownerApplications?: Application[];
  viewerApplication?: { id: string; status: string; message?: string | null } | null;
  viewerSubmissions?: Submission[];
}) | null };

type Submission = { id: string; status: string; onChain: boolean; deliveryHash?: string | null; description?: string | null; pullRequestUrl?: string | null; patchUrl?: string | null; submittedAt: string; reviewedAt?: string | null; reviewNotes?: string | null; developer: { name?: string | null; walletAddress: string } };
type SubmissionResponse = { submissions: Submission[] };

export function IssueDetailView({ issueId, discussion }: { issueId: string; discussion?: string | undefined }) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const currentView = useRef({ issueId, userId: user?.id });
  currentView.current = { issueId, userId: user?.id };
  const actionRequest = useRef(0);
  const { theme, t, locale, rich } = useUiPreferences();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [applicationText, setApplicationText] = useState("");
  const [reuseFix, setReuseFix] = useState(false);
  const [reservedRaw, setReservedRaw] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [fundBy, setFundBy] = useState<string | null>(null);
  const [settlementPercent, setSettlementPercent] = useState("50");
  const [chatOptions, setChatOptions] = useState<ChatEvidence[]>([]);
  const [olderChat, setOlderChat] = useState<string | null>();
  const [chatRange, setChatRange] = useState<{ fromMessageId: string; toMessageId: string } | null>(null);
  useEffect(() => {
    setDisputeReason("");
    setCounterStatement("");
    setChatOptions([]);
    setOlderChat(undefined);
    setChatRange(null);
    setCounterFiles([]);
    setEvidenceFiles([]);
  }, [issueId, user?.id]);
  const [counterFiles, setCounterFiles] = useState<string[]>([]);
  const [counterStatement, setCounterStatement] = useState("");
  const [deliveryFiles, setDeliveryFiles] = useState<string[]>([]);
  const [evidenceFiles, setEvidenceFiles] = useState<string[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [deliveryDeadline, setDeliveryDeadline] = useState(defaultDeliveryDeadline);
  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [requiresTests, setRequiresTests] = useState(false);
  const checksRequired = useRef(false);
  const viewed = useRef<string | null>(null);
  const [testsPassed, setTestsPassed] = useState(false);
  const [draftSaves, setDraftSaves] = useState(0);
  const deliverySummary = useRef<HTMLTextAreaElement>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [preparedSubmit, setPreparedSubmit] = useState<PreparedStep | null>(null);
  const [txIntents, setTxIntents] = useState<string[] | null>(null);
  const [disputeConfirm, setDisputeConfirm] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState<Submission | null>(null);
  const [ask, setAsk] = useState<Confirmation | null>(null);
  const [fundConfirm, setFundConfirm] = useState<{ applicationId?: string; raw: bigint } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);
  const [seenLatestId, setSeenLatestId] = useState<string | null>(null);
  const [deliveryChanged, setDeliveryChanged] = useState(false);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [deliveryDescription, setDeliveryDescription] = useState("");
  const [pullRequestUrl, setPullRequestUrl] = useState("");
  const [commitSha, setCommitSha] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const setupFocus = useRef(false);
  const [scopeRequest, setScopeRequest] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const saved = params.get("tab");
    setActiveTab(DETAIL_TABS.find((tab) => tab === saved) ?? "overview");
    if (params.get("setup") !== "1") return;
    setupFocus.current = true;
    params.delete("setup");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  }, [issueId]);
  const [discussionFocus, setDiscussionFocus] = useState<{ commentId?: string; notificationIds?: string[] } | null>(null);
  const [discussionCount, setDiscussionCount] = useState<number>();
  const bountyMenu = useRef<HTMLDetailsElement>(null);
  const checksSection = useRef<HTMLDivElement>(null);
  const editHeading = useRef<HTMLHeadingElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [actionsUnavailable, setActionsUnavailable] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");
  const [myApplication, setMyApplication] = useState<{ id: string; status: string; message?: string | null } | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategory, setEditCategory] = useState("BUG_FIX");
  const [editBounty, setEditBounty] = useState<number>(0);
  const chainTimer = useRef<number | null>(null);
  const stopChain = useCallback(() => {
    if (chainTimer.current !== null) window.clearInterval(chainTimer.current);
    chainTimer.current = null;
    setChainPending(false);
  }, []);

  // Refreshes in place; the full-page loader and error reset happen only when the issue id changes (see effect below).
  const load = useCallback(async (scope: "overview" | "initial" | "applications" = "overview") => {
    const isCurrent = () => currentView.current.issueId === issueId && currentView.current.userId === user?.id;
    if (!isCurrent()) return;
    const request = ++actionRequest.current;
    setActionsUnavailable(false);
    const initial = scope === "initial";
    const includeApplications = scope !== "overview";
    const key = ["issue-detail", issueId, user?.id ?? null];
    const variables = { id: issueId, initial, includeApplications };
    let found = false;
    try {
      const result = initial
        ? await queryClient.fetchQuery({
            queryKey: [...key, "initial"],
            queryFn: () => graphqlRequest<DetailResponse>(ISSUE_QUERY, variables),
            staleTime: 0,
            retry: false,
          })
        : await graphqlRequest<DetailResponse>(ISSUE_QUERY, variables);
      if (!isCurrent()) return;
      const next = result.issue;
      found = Boolean(next);
      queryClient.setQueryData<DetailResponse["issue"]>(key, (cached) => initial || !next ? next : { ...cached, ...next });
      if (next) {
        checksRequired.current = !next.noExecutableTests;
        setRequiresTests(checksRequired.current);
        if (includeApplications) {
          setApplications(next.ownerApplications ?? []);
          setMyApplication(next.viewerApplication ?? null);
        }
        if (initial) {
          const { reservation, viewerSubmissions } = next;
          setReservationId(reservation?.status === "AWAITING_FUNDING" && next.clientId === user?.id ? reservation.id : null);
          setReservedRaw(reservation?.amountRaw ?? null);
          setFundBy(reservation?.status === "AWAITING_FUNDING" ? reservation.expiresAt ?? null : null);
          setSubmissions(viewerSubmissions ?? []);
          const viewKey = `${issueId}:${user?.id}`;
          if (user?.id && viewed.current !== viewKey) {
            viewed.current = viewKey;
            void recordView(issueId);
          }
        }
        setIssue({ ...next, bountyAmount: Number(next.bountyAmount.formatted), bountyRaw: next.bountyAmount.raw, bountyDecimals: next.bountyAmount.decimals });
      } else {
        setIssue(null);
        setError("Bounty not found.");
      }
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.message : "Bounty not found.");
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
    if (!found || !user?.id || !isCurrent() || actionRequest.current !== request) return;
    try {
      const { issue: actions } = await graphqlRequest<{ issue: Pick<IssueDetail, "viewerCapabilities" | "escrow"> | null }>(ACTIONS_QUERY, { id: issueId });
      if (!actions || !isCurrent() || actionRequest.current !== request) return;
      setIssue((current) => current?.id === issueId ? {
        ...current,
        viewerCapabilities: actions.viewerCapabilities ?? null,
        escrow: current.escrow ? { ...current.escrow, availableActions: actions.escrow?.availableActions ?? [] } : null,
      } : current);
    } catch {
      if (isCurrent() && actionRequest.current === request) setActionsUnavailable(true);
    }
  }, [issueId, queryClient, user?.id, setError]);

  const [testSource, setTestSource] = useState<Source | null>(null);
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const [checkCounts, setCheckCounts] = useState<{ approved: number; drafts: number } | null>(null);
  const onCheckCounts = useCallback((approved: number | null, drafts = 0) => {
    if (approved !== null) setCheckCounts({ approved, drafts });
  }, []);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      const menu = bountyMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      const menu = bountyMenu.current;
      if (event.key !== "Escape" || !menu?.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const onExecutableChange = useCallback((hasTests: boolean) => {
    if (checksRequired.current === hasTests) return;
    checksRequired.current = hasTests;
    setRequiresTests(hasTests);
    void load();
  }, [load]);

  useEffect(() => {
    const key = ["issue-detail", issueId, user?.id ?? null];
    const cached = queryClient.getQueryData<NonNullable<DetailResponse["issue"]>>(key);
    setError(null);
    if (cached) {
      checksRequired.current = !cached.noExecutableTests;
      setRequiresTests(checksRequired.current);
      setIssue({ ...cached, bountyAmount: Number(cached.bountyAmount.formatted), bountyRaw: cached.bountyAmount.raw, bountyDecimals: cached.bountyAmount.decimals });
      setIsLoading(false);
    } else { setIssue(null); setIsLoading(true); }
    setApplications(cached?.ownerApplications ?? []);
    setMyApplication(cached?.viewerApplication ?? null);
    setSubmissions(cached?.viewerSubmissions ?? []);
    setReservationId(null);
    setReservedRaw(null);
    setFundBy(null);
    void load("initial");
  }, [issueId, load, queryClient, user?.id, setError]);

  const refreshSubmissions = useCallback(async () => {
    const refreshed = await graphqlRequest<SubmissionResponse>(SUBMISSIONS_QUERY, { issueId });
    setSubmissions(refreshed.submissions);
  }, [issueId]);
  useEffect(() => { setSeenLatestId(null); setDeliveryChanged(false); setReleaseTarget(null); setDisputeConfirm(false); setFundConfirm(null); setAsk(null); }, [issueId]);
  const latestDelivery = submissions[0];
  useEffect(() => { if (latestDelivery) setSeenLatestId((seen) => seen ?? latestDelivery.id); }, [latestDelivery]);

  // Live refresh: the server emits escrow:invalidate to the task room when a confirmed transaction changes the escrow.
  useEffect(() => {
    if (!user) return;
    const socket = io({ withCredentials: true, transports: ["websocket"] });
    socket.emit("task:join", issueId);
    socket.on("escrow:invalidate", () => { stopChain(); void load(); void refreshSubmissions().catch(() => undefined); });
    return () => { socket.disconnect(); };
  }, [user, issueId, load, stopChain, refreshSubmissions]);

  // Fallback after an on-chain action: refresh every 4 seconds, up to 30 times, while the chain confirms.
  const [chainPending, setChainPending] = useState(false);
  const awaitChain = useCallback(() => {
    if (chainTimer.current !== null) window.clearInterval(chainTimer.current);
    setChainPending(true);
    let tries = 0;
    let loading = false;
    chainTimer.current = window.setInterval(() => {
      tries += 1;
      if (!loading) {
        loading = true;
        void load().finally(() => { loading = false; });
      }
      if (tries >= 30) stopChain();
    }, 4000);
  }, [load, stopChain]);
  useEffect(() => () => { if (chainTimer.current !== null) window.clearInterval(chainTimer.current); }, [issueId]);

  const isClient = Boolean(user && issue?.clientId === user.id);
  const canEditBounty = isClient && issue?.status === "OPEN";
  const checksLoaded = canEditBounty && checkCounts !== null;
  useEffect(() => {
    if (!checksLoaded || !setupFocus.current) return;
    setupFocus.current = false;
    const heading = checksSection.current?.querySelector<HTMLElement>("#test-case-heading");
    heading?.focus();
    heading?.scrollIntoView?.({ block: "start" });
  }, [checksLoaded]);
  const { data: unreadDiscussion } = useQuery({
    queryKey: ["notifications", user?.id, "discussion", issueId],
    queryFn: ({ signal }) => graphqlRequest<{ unreadNotificationIds: string[] }>(UNREAD_DISCUSSION, { issueId }, signal),
    enabled: Boolean(user && issue),
  });
  const markDiscussionRead = useCallback((ids: string[]) => {
    if (!ids.length) return;
    void graphqlRequest(MARK_DISCUSSION_READ, { ids })
      .then(() => queryClient.invalidateQueries({ queryKey: ["notifications", user?.id] }))
      .catch(() => undefined);
  }, [queryClient, user?.id]);
  useEffect(() => {
    if (discussion) {
      setActiveTab("overview");
      setDiscussionFocus({ commentId: discussion });
    }
  }, [discussion, issueId]);
  useEffect(() => {
    if (isEditing && activeTab === "overview") {
      editHeading.current?.focus();
    }
  }, [isEditing, activeTab]);
  const openTab = (tab: typeof activeTab) => {
    setActiveTab(tab);
    if (tab !== "overview") setDiscussionFocus(null);
    if (tab !== "overview" && discussion) return router.replace(`/issues/${issueId}?tab=${tab}`, { scroll: false });
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState(window.history.state, "", url);
  };
  const openChecks = (target?: "source" | "criteria") => {
    openTab("overview");
    requestAnimationFrame(() => {
      const box = target && checksSection.current?.querySelector<HTMLElement>(`[data-setup="${target}"]`);
      (box ? box.querySelector<HTMLElement>("textarea:not(:disabled), input:not(:disabled), select:not(:disabled)") ?? box : checksSection.current?.querySelector<HTMLElement>("#test-case-heading"))?.focus();
    });
  };
  // The server's availability entry for an action; absent means the action does not apply to this task right now.
  const actionOf = (name: string) => issue?.escrow?.availableActions?.find((item) => item.action === name) ?? null;
  const actionEnabled = (name: string) => { const entry = actionOf(name); return Boolean(entry && !entry.reasonDisabled); };
  const reasonLine = (name: string) => { const reason = actionOf(name)?.reasonDisabled; return reason ? <p className="mut" style={{ fontSize: 12 }}>{t(reason)}</p> : null; };
  // The card shows only when the server lists an action or evidence step for this viewer; the status check lives there.
  const escrowCardVisible = Boolean(issue?.viewerCapabilities?.canSubmitEvidence || ESCROW_ACTIONS.some((action) => issue?.viewerCapabilities?.[action.flag] && actionOf(action.action)));

  const isDeveloper = Boolean(user && issue?.developerId === user.id);
  const isAdmin = user?.role === "ADMIN";
  const canChat = Boolean(user && (isClient || isDeveloper || (isAdmin && issue?.status === "DISPUTED")));

  // Unread badge on the Bounty Chat tab: the server count is the only source; refetch it on each realtime message from the other side.
  const [chatUnread, setChatUnread] = useState(0);
  const chatTabOpen = activeTab === "chat";
  const chatEnabled = canChat && Boolean(issue?.developerId);
  const viewerId = user?.id;
  useEffect(() => {
    if (!chatEnabled) return;
    if (chatTabOpen) { setChatUnread(0); return; }
    let active = true;
    const refresh = () => void graphqlRequest<{ unreadMessageCount: number }>(UNREAD_QUERY, { issueId })
      .then((result) => { if (active) setChatUnread(result.unreadMessageCount); })
      .catch(() => undefined);
    refresh();
    const client = io({ transports: ["websocket", "polling"], withCredentials: true });
    client.on("connect", () => client.emit("task:join", issueId, () => undefined));
    client.on("message:new", (message: { issueId: string; senderId: string }) => {
      if (message.issueId === issueId && message.senderId !== viewerId) refresh();
    });
    return () => { active = false; client.disconnect(); };
  }, [chatEnabled, chatTabOpen, issueId, viewerId]);

  // Each on-chain step is recorded against its intent before its receipt is awaited (see sendPreparedCalls).
  const recordTx = async (intentId: string, txHash: string) => {
    await graphqlRequest(RECORD_TX, { id: intentId, hash: txHash });
  };
  const sendTracked = async (steps: PreparedStep[]) => {
    setTxIntents(steps.map((step) => step.intentId));
    let sent = false;
    const record: typeof recordTx = async (intentId, txHash) => { await recordTx(intentId, txHash); sent = true; };
    await sendPreparedCalls(steps, record, user!.walletAddress).catch((reason: unknown) => { if (!sent) setTxIntents(null); throw reason; });
  };
  const cancelRelease = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (releaseTarget) cancelRelease.current?.focus(); }, [releaseTarget]);
  const cancelDispute = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (disputeConfirm) cancelDispute.current?.focus(); }, [disputeConfirm]);
  const onTxSettled = useCallback((settled: "CONFIRMED" | "FAILED") => {
    stopChain(); void load();
    if (settled === "CONFIRMED") setTxIntents(null);
  }, [stopChain, load]);

  // Uploads one file for this task and returns its attachment id; the server checks the uploader's role in the task.
  const loadChatOptions = async () => {
    setIsWorking(true);
    try {
      const { messages } = await graphqlRequest<{ messages: { edges: { node: ChatEvidence }[]; pageInfo: { hasNextPage: boolean; startCursor: string } } }>(EVIDENCE_CHAT, { issue: issueId, after: olderChat });
      if (currentView.current.issueId !== issueId || currentView.current.userId !== user?.id) return;
      const items = messages.edges.map(edge => edge.node).filter(m =>
        m.type === "TEXT" && (m.senderId === issue?.client.id || m.senderId === issue?.developerId));
      setChatOptions(current => [...items, ...current]);
      setOlderChat(messages.pageInfo.hasNextPage ? messages.pageInfo.startCursor : null);
    } catch { setError("Could not load the conversation."); }
    finally { setIsWorking(false); }
  };
  const chatOption = (m: ChatEvidence) => <option key={m.id} value={m.id}>{new Date(m.createdAt).toLocaleString(locale)} · {m.senderId === issue?.client.id ? t("Client") : t("Developer")} · {m.content.slice(0, 100)}</option>;
  const evidenceInput = (ids: string[], update: (ids: string[]) => void) => (
    <>
    <FormField label={t("Evidence files (optional)")}>
      <input type="file" multiple disabled={isWorking || ids.length >= 10} onChange={async (event) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (files.length + ids.length > 10) { setError("Attach up to 10 files."); return; }
        setIsWorking(true);
        const results = await Promise.allSettled(files.map(file => attachFile(file, "EVIDENCE")));
        if (currentView.current.issueId !== issueId || currentView.current.userId !== user?.id) { setIsWorking(false); return; }
        update([...ids, ...results.flatMap(r => r.status === "fulfilled" ? [r.value] : [])]);
        if (results.some(r => r.status === "rejected")) setError("Some files could not be uploaded. Check the attachment count before submitting.");
        setIsWorking(false);
      }} />
      {ids.length > 0 && <span className="mut">{" "}{t("{count} file(s) attached", { count: ids.length })}</span>}
    </FormField>
    {olderChat !== null && <button type="button" className="btn btn-o btn-sm" disabled={isWorking} onClick={() => void loadChatOptions()}>{olderChat ? t("Load earlier messages") : t("Cite a chat excerpt")}</button>}
    {olderChat === null && !chatOptions.length && <p>{t("No messages to select")}</p>}
    {chatOptions.length > 0 && <fieldset className="grid gap-2">
      <legend>{t("Chat excerpt (optional)")}</legend>
      <select className="inp" aria-label={t("First message")} value={chatRange?.fromMessageId ?? ""} onChange={e => setChatRange(e.target.value ? { fromMessageId: e.target.value, toMessageId: e.target.value } : null)}>
        <option value="">{t("No selected excerpt")}</option>{chatOptions.map(chatOption)}
      </select>
      {chatRange && <select className="inp" aria-label={t("Last message")} value={chatRange.toMessageId} onChange={e => setChatRange({ ...chatRange, toMessageId: e.target.value })}>
        {chatOptions.slice(chatOptions.findIndex(m => m.id === chatRange.fromMessageId)).map(chatOption)}
      </select>}
    </fieldset>}
    </>
  );

  const attachFile = async (file: File, purpose: "DELIVERY" | "EVIDENCE") => {
    setUploadStatus(`Uploading ${file.name}…`);
    try {
      const { attachmentId } = await uploadFile(file, purpose, issueId);
      setUploadStatus(`${file.name} uploaded.`);
      return attachmentId;
    } catch (reason) {
      setUploadStatus(null);
      throw reason;
    }
  };

  const saveDraft = async () => {
    const draft = await graphqlRequest<{ createSubmissionDraft: { id: string } }>(CREATE_DRAFT, { issue: issueId, submission: draftId, description: deliveryDescription.trim(), pullRequestUrl: pullRequestUrl.trim() || null, commitSha: commitSha.trim() || null, files: deliveryFiles });
    setTestsPassed(false); setPreparedSubmit(null); setDraftSaves((value) => value + 1);
    setDraftId(draft.createSubmissionDraft.id); return draft.createSubmissionDraft.id;
  };
  useEffect(() => { setDraftId(null); setTestsPassed(false); setPreparedSubmit(null); setConfirmSubmit(false); }, [issueId, deliveryDescription, pullRequestUrl, commitSha, deliveryFiles]);

  const hasDelivery = Boolean(deliveryDescription.trim() || pullRequestUrl.trim() || deliveryFiles.length);
  const deliverySteps = [
    { label: "Upload patch", done: requiresTests ? Boolean(draftId) : hasDelivery },
    { label: requiresTests ? "Run tests" : "Run tests (not required)", done: !requiresTests || testsPassed },
    { label: "Prepare", done: Boolean(preparedSubmit) },
    { label: "Sign", done: false },
  ];
  const currentStep = deliverySteps.findIndex((step) => !step.done);

  const prepareDelivery = async () => {
    setIsWorking(true); setError(null);
    try {
      const id = requiresTests && draftId ? draftId : await saveDraft();
      const prepared = await graphqlRequest<{ prepareSubmitWork: PreparedStep }>(PREPARE_SUBMIT, { id });
      setPreparedSubmit(prepared.prepareSubmitWork);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare the submission."); }
    finally { setIsWorking(false); }
  };

  const submitDelivery = async () => {
    setConfirmSubmit(false);
    if (!preparedSubmit || isWorking) return;
    setError(null); setNotice(null);
    if (preparedSubmit.expiresAt && Date.parse(preparedSubmit.expiresAt) <= Date.now()) {
      setPreparedSubmit(null);
      setError("This submission expired before you signed it. Prepare it again.");
      return;
    }
    setIsWorking(true);
    try {
      await sendTracked([preparedSubmit]);
      setPreparedSubmit(null);
      setDeliveryDescription(""); setPullRequestUrl(""); setCommitSha(""); setDeliveryFiles([]); setUploadStatus(null);
      const refreshed = await graphqlRequest<SubmissionResponse>(SUBMISSIONS_QUERY, { issueId });
      setSubmissions(refreshed.submissions);
      setNotice("Work submitted on-chain. The client can review it now.");
      awaitChain();
    } catch (reason) { setPreparedSubmit(null); setError(reason instanceof Error ? reason.message : "Could not submit work."); }
    finally { setIsWorking(false); }
  };

  const reviewDelivery = async (submissionId: string, approved: boolean, deliveryHash?: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      if (approved) {
        const prepared = await graphqlRequest<{ prepareReleaseFunds: PreparedStep }>(PREPARE_RELEASE, { id: issueId, deliveryHash });
        await sendTracked([prepared.prepareReleaseFunds]);
        setNotice("Escrow released on-chain. The developer can claim the payout.");
        awaitChain();
      } else {
        await graphqlRequest(REQUEST_CHANGES, { id: submissionId, notes: reviewNotes.trim() });
        setNotice("Changes requested. The developer has been notified.");
      }
      await refreshSubmissions(); setReviewNotes("");
      await load();
    } catch (reason) {
      if (reason instanceof GraphQLRequestError && reason.code === "DELIVERY_CHANGED") {
        setDeliveryChanged(true);
        await refreshSubmissions().catch(() => undefined);
      } else setError(reason instanceof Error ? reason.message : "Could not review delivery.");
    }
    finally { setIsWorking(false); }
  };
  const confirmRelease = () => {
    const target = releaseTarget;
    setReleaseTarget(null);
    if (target?.deliveryHash) void reviewDelivery(target.id, true, target.deliveryHash);
  };
  const openNewVersion = () => { setSeenLatestId(latestDelivery?.id ?? null); setDeliveryChanged(false); };

  // Runs one prepare mutation from ESCROW_ACTIONS: the server builds the call, the wallet sends it.
  const runEscrowAction = async (action: (typeof ESCROW_ACTIONS)[number], percent?: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      const variables: Record<string, unknown> = action.needsPercent
        ? { issue: issueId, bps: Math.round(Number(percent) * 100) }
        : { issue: issueId };
      const prepared = await graphqlRequest<Record<string, PreparedStep>>(action.mutation, variables);
      await sendTracked([prepared[action.field]!]);
      setNotice(t("{action}: sent on-chain.", { action: t(action.label) }));
      awaitChain();
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not {action}.", { action: t(action.label).toLowerCase() })); }
    finally { setIsWorking(false); }
  };

  const submitCounterpartyEvidence = async (event: React.FormEvent) => {
    event.preventDefault(); setIsWorking(true); setError(null); setNotice(null);
    try {
      const evidence = await graphqlRequest<{ createEvidenceManifest: { id: string } }>(CREATE_EVIDENCE, { issue: issueId, statement: counterStatement.trim(), files: counterFiles, chat: chatRange });
      const prepared = await graphqlRequest<{ prepareSubmitCounterpartyEvidence: PreparedStep }>(SUBMIT_COUNTERPARTY, { issue: issueId, manifest: evidence.createEvidenceManifest.id });
      await sendTracked([prepared.prepareSubmitCounterpartyEvidence]);
      setCounterStatement(""); setCounterFiles([]); setChatRange(null); setNotice("Counterparty evidence sent on-chain."); awaitChain();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not submit evidence."); }
    finally { setIsWorking(false); }
  };

  const submitReview = async (event: React.FormEvent) => {
    event.preventDefault(); setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(SUBMIT_REVIEW, { issue: issueId, rating: reviewRating, comment: reviewComment.trim() || null });
      setNotice("Thanks for the review."); setReviewComment(""); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the review."); }
    finally { setIsWorking(false); }
  };

  const apply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!issue?.viewerCapabilities?.canApply) return;
    setIsWorking(true); setError(null); setNotice(null);
    try {
      const reuseOfIssueId = reuseFix ? issue?.viewerCapabilities?.similarFixIssueId : null;
      await graphqlRequest(APPLY_MUTATION, { input: { issueId, ...(applicationText.trim() ? { message: applicationText.trim() } : {}), ...(reuseOfIssueId ? { reuseOfIssueId } : {}) } });
      setNotice("Application sent. The client will be notified.");
      setApplicationText("");
      await load("applications");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not apply."); }
    finally { setIsWorking(false); }
  };

  const declineReuseOffer = async () => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(DECLINE_REUSE_OFFER, { issueId });
      setNotice("Offer declined. The bounty is now open to everyone.");
      await load("applications");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not decline the offer."); }
    finally { setIsWorking(false); }
  };

  const withdraw = async (applicationId: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(WITHDRAW_APPLICATION, { id: applicationId });
      setNotice("Application withdrawn.");
      await load("applications");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not withdraw application."); }
    finally { setIsWorking(false); }
  };

  const reject = async (applicationId: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(REJECT_APPLICATION, { id: applicationId });
      setNotice("Applicant rejected.");
      await load("applications");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not reject applicant."); }
    finally { setIsWorking(false); }
  };

  const startEditing = () => {
    if (!issue) return;
    if (bountyMenu.current) bountyMenu.current.open = false;
    openTab("overview");
    setEditTitle(issue.title);
    setEditDescription(issue.description);
    setEditCategory(issue.category);
    setEditBounty(issue.bountyAmount);
    setIsEditing(true);
  };

  const updateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issue) return;
    setIsWorking(true); setError(null); setNotice(null);
    try {
      const input: Record<string, unknown> = { id: issueId };
      const nextTitle = editTitle.trim();
      if (nextTitle !== issue.title) input.title = nextTitle;
      const nextDescription = editDescription.trim();
      if (nextDescription !== issue.description) input.description = nextDescription;
      if (editCategory !== issue.category) input.category = editCategory;
      if (Number(editBounty) !== Number(issue.bountyAmount)) input.bountyAmount = String(editBounty);

      await graphqlRequest(UPDATE_ISSUE, { input });
      setNotice("Bounty updated.");
      setIsEditing(false);
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update the bounty."); }
    finally { setIsWorking(false); }
  };

  const assign = async (applicationId: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      const result = await graphqlRequest<{ selectDeveloper: { id: string; amountRaw: string; expiresAt: string } }>(SELECT_DEVELOPER, {
        issue: issueId,
        application: applicationId,
        deadline: new Date(`${deliveryDeadline}T23:59:59Z`).toISOString(),
      });
      setReservationId(result.selectDeveloper.id);
      setReservedRaw(result.selectDeveloper.amountRaw);
      setFundBy(result.selectDeveloper.expiresAt);
      await load("applications");
      await fundEscrow();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not select developer."); }
    finally { setIsWorking(false); }
  };

  // Client funding: sign the funding intent, submit it, then send the approve and deposit calls the server prepared.
  const fundEscrow = async () => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      const { reservation } = await graphqlRequest<{ reservation: ReservationRow | null }>(RESERVATION_QUERY, { issueId });
      if (!reservation) throw new Error("No funding reservation is waiting for this bounty.");
      const intent = await signFundingIntent(reservation, reservation.clientWallet, reservation.developerWallet);
      await graphqlRequest(SUBMIT_FUNDING_INTENT, { id: reservation.id, signature: intent.signature, nonce: intent.nonce, expiry: intent.intentExpiry });
      const prepared = await graphqlRequest<{ prepareEscrowDeposit: { steps: PreparedStep[] } }>(PREPARE_DEPOSIT, { id: reservation.id });
      await sendTracked(prepared.prepareEscrowDeposit.steps);
      setReservationId(null);
      setNotice("Escrow funded. The developer can start the work.");
      awaitChain();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not fund the escrow."); }
    finally { setIsWorking(false); }
  };

  // Client drops a reservation that is still waiting for funding.
  const cancelFunding = async () => {
    if (!reservationId) return;
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(CANCEL_RESERVATION, { id: reservationId });
      setReservationId(null);
      setReservedRaw(null);
      setFundBy(null);
      setNotice("Reservation cancelled.");
      void load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not cancel the reservation."); }
    finally { setIsWorking(false); }
  };

  const cancel = async () => {
    setIsWorking(true); setError(null);
    try { await graphqlRequest(CANCEL_MUTATION, { id: issueId }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not cancel bounty."); }
    finally { setIsWorking(false); }
  };

  const raiseDispute = async () => {
    setDisputeConfirm(false); setIsWorking(true); setError(null); setNotice(null);
    try {
      const evidence = await graphqlRequest<{ createEvidenceManifest: { id: string } }>(CREATE_EVIDENCE, { issue: issueId, statement: disputeReason.trim(), files: evidenceFiles, chat: chatRange });
      const prepared = await graphqlRequest<{ prepareRaiseDispute: PreparedStep }>(PREPARE_RAISE_DISPUTE, { issue: issueId, manifest: evidence.createEvidenceManifest.id });
      await sendTracked([prepared.prepareRaiseDispute]);
      setNotice("Dispute opened on-chain. The arbiter will review the evidence.");
      setShowDisputeForm(false); setDisputeReason(""); setEvidenceFiles([]); setChatRange(null); setUploadStatus(null); awaitChain();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not open dispute."); }
    finally { setIsWorking(false); }
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <div className="h-8 w-48 animate-pulse rounded bg-[var(--sunk)] mb-6" />
        <div className="h-96 animate-pulse rounded-xl bg-[var(--surface)]" />
      </main>
    );
  }

  if (!issue) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <MarketplaceEmpty onResetFilters={() => { router.push("/marketplace"); }} />
        {error && <p className="mt-4 text-sm" style={{ color: "var(--bad)" }}>{t(error)}</p>}
      </main>
    );
  }

  const principalRaw = BigInt(issue.escrow?.amountRaw ?? reservedRaw ?? issue.bountyRaw);
  const payout = splitPayout(principalRaw, PLATFORM_FEE_BPS);
  const devShare = formatTokenAmount(payout.developer, issue.bountyDecimals);
  const platformFee = formatTokenAmount(payout.fee, issue.bountyDecimals);
  const clientTotal = formatTokenAmount(depositTotal(principalRaw, PLATFORM_FEE_BPS), issue.bountyDecimals);
  const reuseRaw = bpsOf(BigInt(issue.bountyRaw), REUSE_PRICE_BPS);
  const reusePrice = formatTokenAmount(reuseRaw, issue.bountyDecimals);
  const reuseDeposit = formatTokenAmount(depositTotal(reuseRaw, PLATFORM_FEE_BPS), issue.bountyDecimals);
  const feePercent = `${PLATFORM_FEE_BPS / 100}%`;
  const newVersion = isClient && (deliveryChanged || Boolean(seenLatestId && latestDelivery && latestDelivery.id !== seenLatestId));

  const statusInfo = issueStatus(issue.status);
  const canFundEscrow = isClient && Boolean(reservationId && issue.viewerCapabilities?.canFund);
  const canReviewDelivery = isClient && issue.status === "IN_PROGRESS" && submissions.some((submission) => submission.status === "SUBMITTED" || submission.status === "UNDER_REVIEW");
  const unreadDiscussionIds = unreadDiscussion?.unreadNotificationIds ?? [];
  const sourcePanel = <SourcePanel key={issue.id} issueId={issue.id} repository={issue.githubRepo ?? null} editable={canEditBounty} autoPrepare={issue.category === "BUG_FIX" && issue.status === "OPEN"} bare={canEditBounty} onSourceChange={setTestSource} />;
  const testCasePanel = <TestCasePanel key={`criteria:${issue.id}:${issue.category}`} issueId={issue.id} owner={isClient} issueStatus={issue.status} category={issue.category} source={testSource}
    issue={{ description: issue.description, imageCount: issue.attachments?.filter((attachment) => attachment.fileMime.startsWith("image/")).length ?? 0, skills: issue.requiredSkills }}
    sourceSlot={canEditBounty ? sourcePanel : undefined} scopeRequest={scopeRequest} onExecutableChange={onExecutableChange} onApprovedCountChange={onCheckCounts} onNextStep={setSetupHint} />;
  const checksBlock = canEditBounty
    ? <div ref={checksSection} data-setup="criteria">{testCasePanel}</div>
    : <>{sourcePanel}{testCasePanel}</>;
  const sourceReady = testSource?.status === "READY";
  const drafts = checkCounts?.drafts ?? 0;
  const nextStepText = checkCounts?.approved ? "Wait for applicants, then select a developer."
    : drafts ? "Review and approve the tests."
    : setupHint ? setupHint
    : !sourceReady && issue.category === "BUG_FIX" ? "Add your source code so submissions can be tested automatically."
    : issue.category === "BUG_FIX" ? "Describe what should happen, then generate tests." : "Add criteria or draft them from the description.";

  const money = (raw: bigint) => `${formatTokenAmount(raw, issue.bountyDecimals)} ${issue.token.symbol}`;
  const splitAt = (clientBps: number) => {
    const split = splitPayout(principalRaw, PLATFORM_FEE_BPS, clientBps);
    return { client: money(split.client), developer: money(split.developer), fee: money(split.fee) };
  };
  const splitText = (clientBps: number) => t("The client gets {client}, the developer gets {developer} and the platform fee is {fee}.", splitAt(clientBps));
  const settlementBps = settlementPercent.trim() && Number(settlementPercent) >= 0 && Number(settlementPercent) <= 100 ? Math.round(Number(settlementPercent) * 100) : null;
  const proposedBps = issue.escrow?.settlementClientBps;
  const ruledBps = issue.escrow?.rulingClientBps;
  const ruledSplit = ruledBps == null ? "" : ` ${splitText(ruledBps)}`;
  const outcomes: Record<string, string> = {
    revokeSettlement: t("Withdraws your proposal. No money moves."),
    acceptSettlement: proposedBps == null ? "" : `${splitText(proposedBps)} ${t("This closes the bounty and cannot be undone.")}`,
    challengeRuling: t("Asks the arbiter for a final ruling. No money moves yet."),
    finalizeRuling: `${t("Pays both sides as the arbiter ruled and closes the bounty.")}${ruledSplit}`,
    finalizeArbiterTimeoutSplit: splitText(5000),
    claimMissedDeliveryRefund: t("Returns {total} to the client, fee included, and closes the bounty.", { total: splitAt(10_000).client }),
    claimReviewTimeout: t("Pays the developer {amount} and closes the bounty.", { amount: money(payout.developer) }),
    proposeSettlement: settlementBps === null ? t("Enter a share between 0 and 100.") : `${splitText(settlementBps)} ${t("Money moves only if the other side accepts.")}`,
  };

  const timeLeft = (until?: string | null) => {
    const minutes = Math.max(1, Math.floor((Date.parse(until ?? "") - now) / 60_000));
    const [value, unit] = minutes >= 2880 ? [Math.floor(minutes / 1440), "day"] : minutes >= 120 ? [Math.floor(minutes / 60), "hour"] : [minutes, "minute"];
    return new Intl.NumberFormat(locale ?? "en", { style: "unit", unit, unitDisplay: "long" }).format(value);
  };
  const focusSection = (id: string) => requestAnimationFrame(() => {
    const section = document.getElementById(id);
    section?.scrollIntoView?.({ block: "start" });
    section?.focus({ preventScroll: true });
  });
  const claimButton = (name: string) => {
    const action = ESCROW_ACTIONS.find((item) => item.action === name)!;
    return issue.viewerCapabilities?.[action.flag] && actionEnabled(name)
      ? { action: name, label: t(action.label), icon: action.icon, run: () => void runEscrowAction(action) }
      : {};
  };
  const nextStep = (): { text: string; label?: string; icon?: LucideIcon; run?: () => void; action?: string } => {
    const { escrow } = issue;
    const devAmount = money(payout.developer);
    const toDelivery = () => { openTab("delivery"); focusSection("workroom-delivery-tab"); };
    const browse = { label: t("Browse open bounties"), icon: ScanSearch, run: () => router.push("/marketplace") };
    if (issue.status === "CANCELLED") return { text: t("This bounty was cancelled. There is nothing left to do.") };
    if (issue.status === "COMPLETED") {
      const mine = BigInt((isClient ? escrow?.clientAmountRaw : isDeveloper ? escrow?.developerAmountRaw : null) ?? 0);
      if (mine > 0n) return { text: t("This bounty is finished and {amount} is yours. If it is not in your wallet yet, withdraw it on the Wallet page.", { amount: money(mine) }), label: t("Open wallet"), icon: Wallet, run: () => router.push("/wallet") };
      if (isClient && escrow?.developerAmountRaw) return { text: t("This bounty is finished. The developer was paid {amount}.", { amount: money(BigInt(escrow.developerAmountRaw)) }) };
      return { text: t("This bounty is finished.") };
    }
    if (chainPending) return { text: t("The blockchain is confirming your transaction. This page updates by itself.") };

    if (issue.status === "DISPUTED" && !isClient && !isDeveloper && !isAdmin) return { text: t("This bounty is in dispute. The money is frozen until it is resolved.") };
    const stall = actionOf("finalizeArbiterTimeoutSplit")?.enabledAt;
    if (issue.status === "DISPUTED" && isAdmin) return {
      text: stall && Date.parse(stall) > now ? t("Both sides are waiting for a ruling. {left} left.", { left: timeLeft(stall) }) : t("This bounty is in dispute. The money is frozen until it is resolved."),
      label: t("Open disputes"), icon: Gavel, run: () => router.push("/admin"),
    };
    if (issue.status === "DISPUTED" && issue.viewerCapabilities?.canSubmitEvidence) return {
      text: t("A dispute is open and the money is frozen. Send your side within {left}.", { left: timeLeft(actionOf("postInitialRuling")?.enabledAt) }),
      label: t("Send my side"), icon: FileUp, run: () => focusSection("escrow-actions"),
    };
    if (issue.viewerCapabilities?.canAcceptSettlement && proposedBps != null) {
      const split = splitAt(proposedBps);
      return {
        text: t(isClient ? "The developer proposes to end the bounty now: you get {mine} and they get {theirs}. If you do nothing, the current deadlines still apply." : "The client proposes to end the bounty now: you get {mine} and they get {theirs}. If you do nothing, the current deadlines still apply.", { mine: isClient ? split.client : split.developer, theirs: isClient ? split.developer : split.client }),
        label: t("See the proposal"), icon: Handshake, run: () => focusSection("escrow-actions"),
      };
    }
    if (issue.status === "DISPUTED") {
      const ruling = actionOf("finalizeRuling");
      if (actionEnabled("finalizeArbiterTimeoutSplit")) return { text: t("The arbiter did not rule in time, so the money can be split in half: the client gets {client} and the developer gets {developer}.", splitAt(5000)), ...claimButton("finalizeArbiterTimeoutSplit") };
      if (issue.viewerCapabilities?.canChallengeRuling) return { text: t("The arbiter has ruled. If you disagree, challenge the ruling within {left}.", { left: timeLeft(ruling?.enabledAt) }) + ruledSplit, label: t("See your options"), icon: Gavel, run: () => focusSection("escrow-actions") };
      if (actionEnabled("finalizeRuling")) return { text: t("The ruling is final. You can now pay out the money as the arbiter decided.") + ruledSplit, ...claimButton("finalizeRuling") };
      if (ruling?.enabledAt) return { text: t("The arbiter has ruled. The money can be paid out in {left}.", { left: timeLeft(ruling.enabledAt) }) + ruledSplit };
      return { text: stall ? t("The money is frozen while the arbiter decides. If there is no ruling within {left}, the money can be split in half.", { left: timeLeft(stall) }) : t("The money is frozen while the arbiter decides.") };
    }

    if (issue.status === "IN_PROGRESS") {
      const changesRequested = Boolean(submissions.find((submission) => submission.status === "SUBMITTED")?.reviewNotes);
      const reviewLeft = timeLeft(escrow?.reviewDeadline);
      const reviewOver = actionEnabled("claimReviewTimeout");
      const due = escrow?.deliveryDeadline ? new Date(escrow.deliveryDeadline).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) : "";
      const submit = issue.viewerCapabilities?.canSubmit ? { label: t("Submit work"), icon: Send, run: toDelivery } : {};
      if (isClient && (escrow?.deliveryHash || canReviewDelivery)) return {
        text: !escrow?.reviewDeadline ? t("The developer has delivered. Review the work.")
          : reviewOver ? t("Your review time is over, so the developer can collect {amount}. You can still release it yourself.", { amount: devAmount })
          : changesRequested ? t("You asked for changes. The developer can still collect the payment in {left}, so release it or open a dispute before then.", { left: reviewLeft })
          : t("You have {left} to review the delivery. After that, the developer can collect the payment without you.", { left: reviewLeft }),
        label: t("Review delivery"), icon: ClipboardCheck, run: toDelivery,
      };
      if (isClient) return actionEnabled("claimMissedDeliveryRefund")
        ? { text: t("Nothing was delivered by the deadline. You can take back {total}, fee included.", { total: splitAt(10_000).client }), ...claimButton("claimMissedDeliveryRefund") }
        : { text: escrow?.deliveryDeadline ? t("The developer is working and has {left} left to deliver. You do not need to do anything yet.", { left: timeLeft(escrow.deliveryDeadline) }) : t("The developer is working. You do not need to do anything yet.") };
      if (isDeveloper && !escrow?.deliveryHash) return actionEnabled("claimMissedDeliveryRefund")
        ? { text: t("The delivery deadline has passed. The client can now take the money back.") }
        : { text: t("{amount} is locked for you. Submit your work before {due}.", { amount: devAmount, due }), ...submit };
      if (isDeveloper) return reviewOver ? { text: t("The client did not review in time. You can collect {amount} now.", { amount: devAmount }), ...claimButton("claimReviewTimeout") }
        : changesRequested && actionEnabled("submitWork") ? { text: t("The client asked for changes. Submit a new version before {due}.", { due }), ...submit }
        : { text: t("Waiting for the client to review. If they do nothing within {left}, you can collect {amount} yourself.", { left: reviewLeft, amount: devAmount }) };
      return { text: t("A developer is already working on this bounty."), ...browse };
    }

    if (issue.status === "AWAITING_FUNDING") {
      const expired = Boolean(fundBy && Date.parse(fundBy) <= now);
      if (isClient && expired) return { text: t("The 24 hours to deposit have passed. No money was taken. The bounty reopens shortly so you can select again.") };
      if (isClient && reservationId) return {
        text: t("Deposit {total} within {left}, including the {fee} fee. The developer starts once the money is locked.", { total: money(depositTotal(principalRaw, PLATFORM_FEE_BPS)), left: timeLeft(fundBy), fee: money(payout.fee) }),
        ...(canFundEscrow ? { label: t("Fund escrow"), icon: Lock, run: () => setFundConfirm({ raw: principalRaw }) } : {}),
      };
      if (isClient) return { text: t("Your deposit is waiting for blockchain confirmation.") };
      if (user && fundBy) return { text: expired ? t("The client did not deposit in time, so no money is locked. Do not start working.") : t("Waiting for the client to deposit, {left} left. Do not start working yet.", { left: timeLeft(fundBy) }) };
      return { text: t("The client has selected a developer and is funding the bounty.") };
    }

    const closed = Boolean(issue.expiresAt && Date.parse(issue.expiresAt) <= now);
    if (isClient) {
      const waiting = applications.filter((application) => application.status === "PENDING");
      if (closed) return { text: t("The application deadline has passed, so nobody can be selected. Cancel this bounty and post a new one to continue.") };
      if (waiting.length > 0) return {
        text: waiting.some((application) => application.reuseOfIssueId) ? t("Choose someone to start. Each applicant shows the amount you would deposit.")
          : t("Choose someone to start. You will deposit {total}, including a {fee} fee.", { total: money(depositTotal(principalRaw, PLATFORM_FEE_BPS)), fee: money(payout.fee) }),
        label: t("View applicants"), icon: Users, run: () => focusSection("applicants"),
      };
      if (!checkCounts || checkCounts.approved) return { text: t("Wait for applicants, then select a developer.") };
      return { text: t(nextStepText), label: t("Set up checks"), icon: ClipboardCheck, run: () => openChecks(sourceReady ? "criteria" : "source") };
    }
    const applyButton = { label: t("Apply"), icon: Send, run: () => focusSection("apply") };
    if (closed) return { text: t("Applications are closed for this bounty."), ...browse };
    if (!user) return { text: t("Connect your wallet to apply. You receive {amount} once the client approves your work.", { amount: devAmount }), ...applyButton };
    if (myApplication?.status === "PENDING") return { text: t("Your application is in. Waiting for the client to choose.") };
    if (myApplication?.status === "REJECTED") return { text: t("The client did not select you for this bounty."), ...browse };
    if (issue.viewerCapabilities?.canApply) return { text: t("Apply for this bounty. You receive {amount} once the client approves your work.", { amount: devAmount }), ...applyButton };
    return { text: t("This bounty is accepting applications.") };
  };
  const step = nextStep();

  const isTestDraft = (sub: Submission) => !sub.onChain && (sub.status === "DRAFT" || sub.status === "SUPERSEDED");
  const deliveries = submissions.filter(sub => !isTestDraft(sub));
  const testDrafts = submissions.filter(isTestDraft);
  const renderSubmission = (sub: Submission, version?: number) => (
    <div
      key={sub.id}
      style={{
        border: "1px solid var(--line)",
        borderRadius: 6,
        padding: 14,
        background: "var(--surface)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontWeight: 600, fontSize: "13.5px" }}>
          {version === undefined ? t("Test draft") : t("Delivery v{version}", { version })}
        </span>
        <span className={version === undefined ? "badge b-mut" : "badge b-open"}>{t(sub.status.replaceAll("_", " "))}</span>
      </div>
      {sub.deliveryHash && (
        <details>
          <summary className="cursor-pointer text-xs text-[var(--ink-3)]">{t("Technical details")}</summary>
          <p className="mono" style={{ margin: "6px 0 0", fontSize: 12, color: "var(--ink-3)", wordBreak: "break-all" }}>{t("deliveryHash")}{" "}<span style={{ color: "var(--ink-2)" }}>{sub.deliveryHash}</span></p>
        </details>
      )}

      {sub.pullRequestUrl && (
        <div className="pr">
          <span className="mono" style={{ fontSize: 13, color: "var(--link)" }}>
            <ExternalLink className="ico" style={{ width: 14, height: 14, display: "inline" }} /> {sub.pullRequestUrl}
          </span>
        </div>
      )}

      {sub.description && (
        <p style={{ margin: 0, color: "var(--ink-2)", fontSize: 13, whiteSpace: "pre-wrap" }}>
          {sub.description}
        </p>
      )}

      {isClient && sub.patchUrl && (
        <div className="text-sm">
          <div className="flex flex-wrap gap-4 text-[var(--link)]">
            <a href={sub.patchUrl} download>{t("Download patch")}</a>
            <a href="/run-patch.sh" download>{t("Download run-patch.sh")}</a>
          </div>
          <p className="mut my-2">{t("Save both files in a fresh copy of the original source. Open a terminal there (Git Bash on Windows) and replace correct.patch with the downloaded filename.")}</p>
          <code className="mono">bash run-patch.sh correct.patch</code>
        </div>
      )}

      {requiresTests && <>
        <TestRunPanel issueId={issueId} submissionId={sub.id} />
        <p className="mut" style={{ margin: 0, fontSize: 12 }}>{t("Automated checks are a signal, not a guarantee.")}</p>
      </>}
      {sub.reviewNotes && (
        <div style={{ background: "var(--surface-2)", padding: 10, borderRadius: 6, fontSize: 12.5, color: "var(--ink-2)" }}>
          <b>{t("Review notes:")}</b> {sub.reviewNotes}
        </div>
      )}

      {isClient && issue.status === "IN_PROGRESS" && issue.viewerCapabilities?.canRelease && actionOf("releaseFunds") && (sub.status === "SUBMITTED" || sub.status === "UNDER_REVIEW") && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <FormField label={t("Review notes")} hint={t("Shown to the developer. Be specific when requesting changes.")}>
            <textarea
              className="inp"
              rows={3}
              maxLength={2000}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder={t("e.g. Looks good, but please add a test for the zero-balance case.")}
            />
          </FormField>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-o btn-sm"
              disabled={isWorking}
              onClick={() => void reviewDelivery(sub.id, false)}
            ><PencilLine aria-hidden="true" />{t("Request changes")}</button>
            <button
              type="button"
              className="btn btn-ok btn-sm"
              disabled={isWorking || newVersion || !actionEnabled("releaseFunds") || !sub.deliveryHash}
              title={t(actionOf("releaseFunds")?.reasonDisabled ?? "") || undefined}
              onClick={() => setReleaseTarget(sub)}
            ><HandCoins aria-hidden="true" />{t("Release")}</button>
            {reasonLine("releaseFunds")}
          </div>
          <p style={{ margin: 0, fontSize: 12, color: "var(--ink-2)" }}>{t("Release pays the developer {amount} and closes the bounty. It cannot be undone.", { amount: money(payout.developer) })}</p>
          <p className="mut" style={{ margin: 0, fontSize: 12 }}>{t("Change requests are saved on Bloody-Roar only. Nothing is sent on-chain.")}</p>
        </div>
      )}
    </div>
  );

  return (
    <div className={`br ${theme === "dark" ? "dark" : ""}`}>
      <main className="wrap">
        <div className="content" style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 16 }}>
          {actionsUnavailable && <div role="status" className="flex items-center gap-3 text-sm">
            <span>{t("Bounty actions could not be loaded.")}</span>
            <Button variant="outline" size="sm" onClick={() => void load()}><RotateCw />{t("Try again")}</Button>
          </div>}
          {/* Breadcrumbs */}
          <div style={{ fontSize: "12.5px", color: "var(--ink-3)" }}>
            <Link href="/marketplace" style={{ color: "var(--ink-2)", display: "inline-flex", alignItems: "center", gap: 4 }}>
              <ArrowLeft style={{ width: 13, height: 13 }} />{" "}{t("Bounties")}</Link>{" "}
            / <span className="mono">BR-{issue.id.slice(0, 8)}</span>
          </div>

          <header className="dh">
            <div className="dh-title">
              <h1 className="h1">{issue.title}</h1>
              <span className={`badge ${statusInfo.badge}`}>{t(statusInfo.label)}</span>
            </div>
            <div className="dh-meta">
              <span>{t("Client")}{" "}<Link href={`/users/${issue.client.id}`} className="hover:underline"><b>{issue.client.name || t("Client")}</b></Link></span>
              <span>
                {issue.developer ? (
                  <>{t("Developer")}{" "}<Link href={`/users/${issue.developer.id}`} className="hover:underline"><b>{issue.developer.name || issue.developer.walletAddress.slice(0, 8)}</b></Link></>
                ) : (
                  t("Accepting applications")
                )}
              </span>
              <span>{t("Posted")}{" "}<b>{new Date(issue.createdAt).toLocaleDateString(locale)}</b></span>
              <span><Eye className="ico" aria-hidden /> <b className="mono">{issue.viewCount}</b>{" "}{t("views")}</span>
              <span><Users className="ico" aria-hidden /> <b className="mono">{issue.applicationCount ?? applications.length}</b>{" "}{t("applicants")}</span>
              <span><Clock className="ico" aria-hidden />{" "}{t("Deadline")}{" "}<b>{issue.expiresAt ? new Date(issue.expiresAt).toLocaleDateString(locale) : t("Flexible")}</b></span>
              {issue.viewerCapabilities?.similarFixIssueId && (
                <Link href={`/issues/${issue.viewerCapabilities.similarFixIssueId}`} className="cd" data-testid="similar-fix-label">{t("You fixed a similar problem")}</Link>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn btn-o btn-sm" onClick={() => {
                openTab("overview");
                setDiscussionFocus({ notificationIds: unreadDiscussionIds });
              }}>
                <MessageSquare className="h-4 w-4" aria-hidden="true" />{t("Discussion ({count})", { count: discussionCount ?? issue.commentCount ?? 0 })}{unreadDiscussionIds.length > 0 && <span className="badge b-info">{t("{count} new", { count: unreadDiscussionIds.length })}</span>}
              </button>
              {canEditBounty && (
                <details ref={bountyMenu} className="relative ml-auto">
                  <summary aria-label={t("Manage bounty")} className="btn btn-o btn-sm list-none cursor-pointer [&::-webkit-details-marker]:hidden">
                    <Ellipsis className="h-4 w-4" aria-hidden="true" />
                  </summary>
                  <div className="absolute right-0 z-20 mt-2 grid w-48 gap-1 rounded-md border border-[var(--line)] bg-[var(--surface)] p-1 shadow-lg [&>button]:flex [&>button]:items-center [&>button]:gap-2 [&>button>svg]:size-4 [&>button]:shrink-0 [&>button]:rounded [&>button]:px-3 [&>button]:py-2 [&>button]:text-left [&>button]:text-sm [&>button:hover]:bg-[var(--surface-2)] [&>button:disabled]:opacity-50">
                    <button type="button" disabled={isWorking} onClick={startEditing}><Pencil aria-hidden="true" />{t("Edit bounty")}</button>
                    <button type="button" onClick={() => {
                      if (bountyMenu.current) bountyMenu.current.open = false;
                      openChecks();
                    }}><GitBranch aria-hidden="true" />{t("Manage source & checks")}</button>
                    <button type="button" onClick={() => {
                      if (bountyMenu.current) bountyMenu.current.open = false;
                      setScopeRequest((count) => count + 1);
                      openChecks();
                    }}><ScanSearch aria-hidden="true" />{t("Check my scope")}</button>
                    <button type="button" className="border-t border-[var(--line)] text-[var(--bad)]" disabled={isWorking} onClick={() => {
                      if (bountyMenu.current) bountyMenu.current.open = false;
                      bountyMenu.current?.querySelector("summary")?.focus();
                      setAsk({ title: t("Cancel this bounty?"), text: t("It closes for good and applicants are told. No money has been deposited, so nothing is charged."), action: t("Cancel bounty"), danger: true, run: () => void cancel() });
                    }}><CircleX aria-hidden="true" />{t("Cancel bounty")}</button>
                  </div>
                </details>
              )}
            </div>
          </header>

          {issue.noExecutableTests === true && !isClient && issue.status !== "COMPLETED" && issue.status !== "CANCELLED" && (
            <aside role="alert" aria-label={t("Automated checks warning")} style={{ display: "flex", gap: 12, padding: 18, borderRadius: 10, border: "1px solid var(--gold-line)", background: "var(--warn-bg)", color: "var(--warn)" }}>
              <AlertTriangle aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0 }} />
              <div>
                <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{t("This bounty has no automated checks.")}</p>
                <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.5 }}>{t("No automated patch checks or secret screening are enforced for this bounty.")}</p>
              </div>
            </aside>
          )}

          <section className="card" aria-label={t("Next step")}>
            <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <BountyProgress status={issue.status} delivered={Boolean(issue.escrow?.deliveryHash) || canReviewDelivery} skippedDelivery={Boolean(issue.escrow && !issue.escrow.deliveryHash)} refunded={issue.escrow?.resolutionKind === "MISSED_DELIVERY_REFUND"} />
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                  <p style={{ margin: "0 0 4px", fontSize: 12, fontWeight: 600, color: "var(--ink-3)" }}>{t("Next step")}</p>
                  <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{step.text}</p>
                </div>
                {step.label && <button type="button" className="btn btn-p" disabled={isWorking} onClick={step.run}>{step.icon && <step.icon aria-hidden="true" />}{step.label}</button>}
              </div>
            </div>
          </section>

          <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
          <Dialog.Root open={fundConfirm !== null} onOpenChange={(open) => { if (!open) setFundConfirm(null); }}>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
              <Dialog.Content className="fixed left-1/2 top-1/2 z-[101] max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-[var(--surface)] p-5 text-[var(--ink)] shadow-xl">
                <Dialog.Title className="text-lg font-semibold">{t("Check the amount before your wallet opens")}</Dialog.Title>
                <Dialog.Description className="mt-2 text-sm text-[var(--ink-2)]">{t("The money is locked in escrow. The developer is paid when you approve the work, or if you do not review it in time.")}</Dialog.Description>
                {fundConfirm && <dl className="kv" style={{ marginTop: 16 }}>
                  <dt>{t("Developer receives")}</dt><dd className="mono" data-testid="fund-reward">{money(fundConfirm.raw)}</dd>
                  <dt>{t("Platform fee ({feePercent})", { feePercent })}</dt><dd className="mono" data-testid="fund-fee">{money(bpsOf(fundConfirm.raw, PLATFORM_FEE_BPS))}</dd>
                  <dt>{t("You deposit")}</dt><dd className="mono" style={{ color: "var(--gold)", fontWeight: 600 }} data-testid="fund-total">{money(depositTotal(fundConfirm.raw, PLATFORM_FEE_BPS))}</dd>
                  {fundConfirm.applicationId && <><dt>{t("Delivery deadline")}</dt><dd>{new Date(`${deliveryDeadline}T23:59:59Z`).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}</dd></>}
                </dl>}
                <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-[var(--ink-2)]">
                  <li>{t("Your wallet asks you to confirm up to 3 times: the terms, permission to use your USDC, then the deposit. Only the last one moves the {total}.", { total: fundConfirm ? money(depositTotal(fundConfirm.raw, PLATFORM_FEE_BPS)) : "" })}</li>
                  <li>{t("The network also charges a small fee in ETH.")}</li>
                  <li>{fundConfirm?.applicationId ? t("After you continue, you have 24 hours to finish. If you do not, the selection is cancelled and no money is taken.") : t("You have {left} to finish. After that, the selection is cancelled and no money is taken.", { left: timeLeft(fundBy) })}</li>
                </ul>
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                  <Dialog.Close type="button" className="btn btn-o">{t("Cancel")}</Dialog.Close>
                  <button type="button" className="btn btn-p" disabled={isWorking} onClick={() => {
                    const applicationId = fundConfirm?.applicationId;
                    setFundConfirm(null);
                    void (applicationId ? assign(applicationId) : fundEscrow());
                  }}><Wallet aria-hidden="true" />{t("Continue to wallet")}</button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          {/* Tabs */}
          <div className="tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              className={activeTab === "overview" ? "on" : ""}
              onClick={() => openTab("overview")}
            ><FileText aria-hidden="true" />{t("Overview & Scope")}</button>
            <button
              type="button"
              role="tab"
              id="workroom-delivery-tab"
              aria-selected={activeTab === "delivery"}
              className={`scroll-mt-20 ${activeTab === "delivery" ? "on" : ""}`}
              onClick={() => openTab("delivery")}
            ><Package aria-hidden="true" />{t("Delivery & Submissions")}{" "}{submissions.length > 0 && <span className="mono">({submissions.length})</span>}
            </button>
            {canChat && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "chat"}
                className={activeTab === "chat" ? "on" : ""}
                onClick={() => openTab("chat")}
              ><MessageSquare aria-hidden="true" />{t("Bounty Chat")}{chatUnread > 0 && (
                  <span className="tab-badge" aria-label={t("{count} unread messages", { count: chatUnread })}>{chatUnread > 99 ? "99+" : chatUnread}</span>
                )}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "escrow"}
              className={activeTab === "escrow" ? "on" : ""}
              onClick={() => openTab("escrow")}
            ><Lock aria-hidden="true" />{t("Escrow terms")}</button>
          </div>

          {/* Notices & Banners */}
          {txIntents ? <TransactionStatus intentIds={txIntents} onSettled={onTxSettled} /> : chainPending && <div className="banner bn-info"><div>{t("Waiting for chain confirmation")}</div></div>}

          {/* Main 2-column Grid */}
          <div className="cols">
            {/* Left Content Area */}
            <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
              {/* TAB 1: OVERVIEW */}
              {activeTab === "overview" && (
                <>
                  {isEditing && canEditBounty ? (
                    <section className="card">
                      <div className="card-h">
                        <h2 ref={editHeading} tabIndex={-1}>{t("Edit Bounty")}</h2>
                        <button type="button" className="btn btn-o btn-sm" onClick={() => setIsEditing(false)}><X aria-hidden="true" />{t("Cancel")}</button>
                      </div>
                      <div className="card-b">
                        <form onSubmit={updateTask} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <FormField label={t("Title")} required>
                            <input
                              type="text"
                              className="inp"
                              value={editTitle}
                              maxLength={120}
                              placeholder={t("e.g. Fix reentrancy in StakingVault.withdraw()")}
                              onChange={(e) => setEditTitle(e.target.value)}
                              required
                            />
                          </FormField>
                          <FormField label={t("Category")} {...(editCategory !== issue.category ? { hint: "Changing the category unapproves every criterion." } : {})}>
                            <select
                              className="inp"
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                            >
                              {Object.keys(CATEGORY_LABELS).map((cat) => (
                                <option key={cat} value={cat}>
                                  {t(CATEGORY_LABELS[cat] ?? cat)}
                                </option>
                              ))}
                            </select>
                          </FormField>
                          <FormField label={t("Bounty amount ({symbol})", { symbol: issue.token.symbol })} required>
                            <input
                              type="number"
                              className="inp"
                              value={editBounty}
                              onChange={(e) => setEditBounty(Number(e.target.value))}
                              min={1}
                              required
                            />
                          </FormField>
                          <FormField label={t("Description")} hint={t("Markdown supported. Describe the problem and the acceptance criteria.")} required>
                            <textarea
                              className="inp"
                              rows={6}
                              minLength={30}
                              maxLength={5000}
                              value={editDescription}
                              onChange={(e) => setEditDescription(e.target.value)}
                              required
                            />
                          </FormField>
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
                            <button type="button" className="btn btn-o" onClick={() => setIsEditing(false)}><X aria-hidden="true" />{t("Cancel")}</button>
                            <button type="submit" className="btn btn-p" disabled={isWorking}><Save aria-hidden="true" />{t("Save changes")}</button>
                          </div>
                        </form>
                      </div>
                    </section>
                  ) : (
                    <section className="card">
                      <div className="card-h">
                        <h2>{t("Description")}</h2>
                        <span className="badge b-info" style={{ marginLeft: "auto" }}>
                          {t(CATEGORY_LABELS[issue.category] ?? issue.category)}
                        </span>
                      </div>
                      <div className="card-b">
                        <div className="prose-d" data-testid="issue-description">
                          <DescriptionMarkdown>{issue.description}</DescriptionMarkdown>
                        </div>

                        {issue.attachments?.length ? (
                          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", marginTop: 12 }}>
                            {issue.attachments.map((att) => (
                              <ImageZoom
                                key={att.id}
                                src={att.fileUrl}
                                alt={att.fileName}
                                style={{ width: "100%", maxHeight: 200, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }}
                              />
                            ))}
                          </div>
                        ) : null}

                        {issue.requiredSkills.length > 0 && (
                          <div className="tags" style={{ marginTop: 12 }}>
                            {issue.requiredSkills.map((skill) => (
                              <Link key={skill} href={`/marketplace?skills=${encodeURIComponent(skill)}`} className="tag">
                                {skill}
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    </section>
                  )}

                  {checksBlock}
                  <IssueComments key={user?.id ?? "guest"} issueId={issue.id} ownerId={issue.clientId} focus={discussionFocus} refreshKey={unreadDiscussionIds.join(",")} onCountChange={setDiscussionCount} onViewed={markDiscussionRead} />
                </>
              )}

              {/* TAB 2: DELIVERY & SUBMISSIONS */}
              {activeTab === "delivery" && (
                <>
                  {/* Developer: Submit work */}
                  {isDeveloper && issue.status === "IN_PROGRESS" && issue.viewerCapabilities?.canSubmit && actionOf("submitWork") && (
                    <section className="card">
                      <div className="card-h">
                        <h2>{t("Submit your delivery")}</h2>
                        <span className="badge b-prog" style={{ marginLeft: "auto" }}>{t("Awaiting submission")}</span>
                      </div>
                      <div className="card-b">
                        <p style={{ color: "var(--ink-2)", fontSize: "13px", margin: 0 }}>{t("Submit your pull request link and verification notes. The client will review against the contract terms.")}</p>
                        <form onSubmit={(event) => { event.preventDefault(); if (preparedSubmit && !isWorking) setConfirmSubmit(true); }} aria-label={t("Submit your delivery")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <ol className="stepper" aria-label={t("Submission steps")}>
                            {deliverySteps.map((step, index) => (
                              <li key={step.label} className={step.done ? "done" : index === currentStep ? "on" : ""}><span className="n mono">{index + 1}</span>{t(step.label)}</li>
                            ))}
                          </ol>
                          <FormField label={t("Summary of changes")} hint={t("What changed and how the client can verify it.")}>
                            <textarea
                              ref={deliverySummary}
                              aria-label={t("Summary of changes")}
                              className="inp"
                              rows={4}
                              maxLength={4000}
                              value={deliveryDescription}
                              onChange={(e) => setDeliveryDescription(e.target.value)}
                              placeholder={t("e.g. Added a reentrancy guard to withdraw(). Run `bun run contracts:test` to verify.")}
                            />
                          </FormField>
                          <FormField label={t("Pull request URL")}>
                            <input
                              type="url"
                              className="inp"
                              value={pullRequestUrl}
                              onChange={(e) => setPullRequestUrl(e.target.value)}
                              placeholder="https://github.com/org/repo/pull/123"
                            />
                          </FormField>
                          <details>
                            <summary className="cursor-pointer text-sm text-[var(--ink-2)]">{t("Technical details")}</summary>
                            <div className="mt-2">
                              <FormField label={t("Commit SHA (optional)")}>
                                <input
                                  className="inp"
                                  value={commitSha}
                                  onChange={(e) => setCommitSha(e.target.value)}
                                  maxLength={64}
                                  placeholder={t("e.g. 9fceb02")}
                                />
                              </FormField>
                            </div>
                          </details>
                          <FormField
                            label={requiresTests ? t("Patch file (required)") : t("Attach files (optional)")}
                            hint={requiresTests ? t("Attach a .patch or .diff file against the original source. Tests run on this file. A PR link alone is insufficient. Up to 50 MB each.") : t("You can include a .patch or .diff file for the client to apply. Up to 50 MB each.")}
                          >
                            <input
                              type="file"
                              multiple
                              style={{ display: "block", marginTop: 6, fontSize: 12 }}
                              disabled={isWorking}
                              onChange={async (e) => {
                                const picked = Array.from(e.target.files ?? []);
                                try {
                                  const ids = await Promise.all(picked.map((file) => attachFile(file, "DELIVERY")));
                                  setDeliveryFiles((current) => [...current, ...ids]);
                                } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload the file."); }
                                e.target.value = "";
                              }}
                            />
                            {deliveryFiles.length > 0 && <span className="mut">{" "}{t("{count} file(s) attached", { count: deliveryFiles.length })}</span>}
                          </FormField>
                          {uploadStatus && <p className="mut" style={{ fontSize: 12 }}>{t(uploadStatus)}</p>}
                          {requiresTests && <>
                            <Button type="button" variant="outline" style={{ alignSelf: "flex-start" }} disabled={isWorking || !hasDelivery} onClick={() => { setIsWorking(true); void saveDraft().catch((e) => setError(e.message)).finally(() => setIsWorking(false)); }}><Save />{t("Save draft to run tests")}</Button>
                            {draftId && <TestRunPanel key={`${draftId}:${draftSaves}`} issueId={issueId} submissionId={draftId} canRun onPassed={setTestsPassed} />}
                            {!testsPassed && <p className="text-sm">{t("Pass the approved tests on this draft before you prepare the submission.")}</p>}
                          </>}
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
                            {preparedSubmit ? <>
                              <span role="status" className="badge b-open mr-auto">{t("Submission ready")}</span>
                              <button type="button" className="btn btn-o" disabled={isWorking} onClick={() => {
                                setPreparedSubmit(null);
                                deliverySummary.current?.focus();
                              }}><Pencil aria-hidden="true" />{t("Edit delivery")}</button>
                            </> : <button
                              type="button"
                              className="btn btn-o"
                              disabled={isWorking || !hasDelivery || (requiresTests && (!draftId || !testsPassed)) || !actionEnabled("submitWork")}
                              title={t(actionOf("submitWork")?.reasonDisabled ?? "") || undefined}
                              onClick={() => void prepareDelivery()}
                            ><PackageCheck aria-hidden="true" />{t("Prepare submission")}</button>}
                            <button type="submit" className="btn btn-p" disabled={isWorking || !preparedSubmit}><Send aria-hidden="true" />{t("Submit for review")}</button>
                          </div>
                          {preparedSubmit && <Dialog.Root open={confirmSubmit} onOpenChange={setConfirmSubmit}>
                            <Dialog.Portal>
                              <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
                              <Dialog.Content className="fixed left-1/2 top-1/2 z-[101] max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-[var(--surface)] p-5 text-[var(--ink)] shadow-xl">
                                <Dialog.Title className="text-lg font-semibold">{t("Submit delivery for review?")}</Dialog.Title>
                                <Dialog.Description className="mt-2 text-sm text-[var(--ink-2)]">{t("Signing records this version on-chain and starts the client’s review period. You can’t edit this version once submitted. You can submit a revision before the deadline while the bounty is still open.")}</Dialog.Description>
                                <div className="mt-5 flex flex-wrap justify-end gap-2">
                                  <Dialog.Close type="button" className="btn btn-o">{t("Cancel")}</Dialog.Close>
                                  <button type="button" className="btn btn-p" disabled={isWorking} onClick={() => void submitDelivery()}>{t("Sign & submit")}</button>
                                </div>
                              </Dialog.Content>
                            </Dialog.Portal>
                          </Dialog.Root>}
                          {reasonLine("submitWork")}
                        </form>
                      </div>
                    </section>
                  )}

                  {/* Submissions list */}
                  <section className="card">
                    <div className="card-h">
                      <h2>{t("Work Submissions")}</h2>
                      <span className="badge b-mut" style={{ marginLeft: "auto" }}>{t("{count} total", { count: submissions.length })}</span>
                    </div>
                    <div className="card-b">
                      {newVersion && (
                        <div className="banner bn-warn" role="alert">
                          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                            <b>{t("The developer submitted a new version. Review it before releasing.")}</b>
                            <button type="button" className="btn btn-o btn-sm" onClick={openNewVersion}><ExternalLink aria-hidden="true" />{t("Open the new version")}</button>
                          </div>
                        </div>
                      )}
                      {submissions.length === 0 ? (
                        <p style={{ color: "var(--ink-3)", margin: 0 }}>{t("No delivery submitted yet.")}</p>
                      ) : (
                        <>
                          {deliveries.map((sub, idx) => renderSubmission(sub, deliveries.length - idx))}
                          {testDrafts.length > 0 && <details>
                            <summary className="cursor-pointer text-sm text-[var(--ink-2)]">{t("Earlier test drafts")} (<span className="mono">{testDrafts.length}</span>)</summary>
                            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>{testDrafts.map(sub => renderSubmission(sub))}</div>
                          </details>}
                        </>
                      )}
                    </div>
                  </section>
                  {releaseTarget?.deliveryHash && (
                    <div
                      role="presentation"
                      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
                      onClick={(e) => { if (e.target === e.currentTarget) setReleaseTarget(null); }}
                      onKeyDown={(e) => { if (e.key === "Escape") setReleaseTarget(null); }}
                    >
                      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="release-t">
                        <div className="mh">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <h2 id="release-t" style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{t("Release payment")}</h2>
                            <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "2px 0 0" }}>{t("You are approving this exact delivery. A release cannot be undone.")}</p>
                          </div>
                        </div>
                        <div className="mb">
                          <dl className="kv">
                            <dt>{t("Developer receives")}</dt><dd className="mono" data-testid="release-developer">{devShare} {issue.token.symbol}</dd>
                            <dt>{t("Platform fee ({feePercent})", { feePercent })}</dt><dd className="mono" data-testid="release-fee">{platformFee} {issue.token.symbol}</dd>
                            <dt>{t("Paid from your escrow")}</dt><dd className="mono" data-testid="release-total">{clientTotal} {issue.token.symbol}</dd>
                          </dl>
                          <details>
                            <summary className="cursor-pointer text-xs text-[var(--ink-3)]">{t("Technical details")}</summary>
                            <p className="mono" style={{ margin: "6px 0 0", fontSize: 12 }}>{t("deliveryHash")} <span>{`${releaseTarget.deliveryHash.slice(0, 10)}…${releaseTarget.deliveryHash.slice(-6)}`}</span></p>
                          </details>
                          {newVersion && <p className="banner bn-warn" style={{ margin: 0 }}>{t("A newer version was submitted. Cancel and review it first.")}</p>}
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                            <button type="button" className="btn btn-o btn-sm" ref={cancelRelease} onClick={() => setReleaseTarget(null)}><X aria-hidden="true" />{t("Cancel")}</button>
                            <button type="button" className="btn btn-ok btn-sm" disabled={newVersion} onClick={confirmRelease}><HandCoins aria-hidden="true" />{t("Confirm release")}</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 3: CHAT */}
              {escrowCardVisible && (
                <section id="escrow-actions" tabIndex={-1} className="card scroll-mt-20" aria-label={t("Escrow actions")}>
                  <div className="card-h"><h2>{t("Escrow actions")}</h2></div>
                  <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {ESCROW_ACTIONS.filter((action) => action.action !== step.action && issue.viewerCapabilities?.[action.flag] && actionOf(action.action)).map((action) => {
                      const disabled = isWorking || !actionEnabled(action.action);
                      const reason = actionOf(action.action)?.reasonDisabled;
                      return action.needsPercent ? (
                        <div key={action.flag} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>{t("Client share (%)")}<input className="inp" type="number" min={0} max={100} step="0.01" style={{ height: 32, width: 90, fontSize: 12 }} value={settlementPercent} onChange={(e) => setSettlementPercent(e.target.value)} /></label>
                          <button type="button" className="btn btn-o btn-sm" disabled={disabled || settlementBps === null} title={reason ? t(reason) : undefined} onClick={() => void runEscrowAction(action, settlementPercent)}><action.icon aria-hidden="true" />{t(action.label)}</button>
                          {reason && <span className="mut" style={{ fontSize: 12 }}>{t(reason)}</span>}
                          {outcomes[action.action] && <p style={{ margin: 0, fontSize: 12.5, flexBasis: "100%", color: "var(--ink-2)" }}>{outcomes[action.action]}</p>}
                        </div>
                      ) : (
                        <div key={action.flag} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <button type="button" className="btn btn-o btn-sm" disabled={disabled} title={reason ? t(reason) : undefined} onClick={() => void runEscrowAction(action)}><action.icon aria-hidden="true" />{t(action.label)}</button>
                          {reason && <span className="mut" style={{ fontSize: 12 }}>{t(reason)}</span>}
                          {outcomes[action.action] && <p style={{ margin: 0, fontSize: 12.5, flexBasis: "100%", color: "var(--ink-2)" }}>{outcomes[action.action]}</p>}
                        </div>
                      );
                    })}
                    {issue.viewerCapabilities?.canSubmitEvidence && (
                      <form onSubmit={submitCounterpartyEvidence} style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
                        <FormField label={t("Your statement")} hint={t("At least 10 characters. Be specific and factual.")} required>
                          <textarea className="inp" rows={4} minLength={10} maxLength={5000} required value={counterStatement} onChange={(e) => setCounterStatement(e.target.value)} placeholder={t("Explain your side of the dispute and what the evidence shows.")} />
                        </FormField>
                        {evidenceInput(counterFiles, setCounterFiles)}
                        <button type="submit" className="btn btn-o btn-sm" disabled={isWorking || counterStatement.trim().length < 10}><FileUp aria-hidden="true" />{t("Submit counterparty evidence")}</button>
                      </form>
                    )}
                  </div>
                </section>
              )}
              {isClient && issue.status === "COMPLETED" && (
                <section className="card">
                  <div className="card-h"><h2>{t("Review the developer")}</h2></div>
                  <form onSubmit={submitReview} className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <FormField label={t("Rating")}>
                      <select className="inp" value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))}>
                        {[5, 4, 3, 2, 1].map((stars) => <option key={stars} value={stars}>{stars} {stars === 1 ? t("star") : t("stars")}</option>)}
                      </select>
                    </FormField>
                    <FormField label={t("Comment (optional)")}>
                      <textarea className="inp" rows={3} maxLength={2000} value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} placeholder={t("How was working with this developer? Quality, communication, speed.")} />
                    </FormField>
                    <button type="submit" className="btn btn-p btn-sm" disabled={isWorking}><Star aria-hidden="true" />{t("Submit review")}</button>
                  </form>
                </section>
              )}
              {activeTab === "chat" && canChat && issue.developerId && (
                <section className="card">
                  <div className="card-h">
                    <h2>{t("Bounty Room")}</h2>
                    <span style={{ fontSize: "12px", color: "var(--ink-3)", marginLeft: "auto" }}>{t("Encrypted & AI-guarded communication")}</span>
                  </div>
                  <div style={{ padding: 14 }}>
                    <ChatRoom
                      issueId={issue.id}
                      issueTitle={issue.title}
                      readOnly={!user || !canWriteIssueChat({ clientId: issue.clientId, developerId: issue.developerId ?? null, status: issue.status }, user)}
                    />
                  </div>
                </section>
              )}

              {activeTab === "chat" && canChat && !issue.developerId && (
                <section className="card">
                  <div className="card-h"><h2>{t("Bounty Room")}</h2></div>
                  <div className="card-b" style={{ color: "var(--ink-2)" }}>
                    {isClient ? t("The room opens once you select a developer from the applicants.") : t("The room opens once the client selects you.")}
                  </div>
                </section>
              )}

              {/* TAB 4: ESCROW TERMS */}
              {activeTab === "escrow" && (
                <section className="card">
                  <div className="card-h">
                    <h2>{t("Escrow terms")}</h2>
                  </div>
                  <div className="card-b">
                    <div className="calldata">
                      <dl className="kv">
                        <dt>{t("Total Locked (client pays)")}</dt>
                        <dd className="mono" style={{ color: "var(--gold)", fontWeight: 600 }}>
                          {clientTotal} {issue.token.symbol}
                        </dd>
                        <dt>{t("Developer Net")}</dt>
                        <dd className="mono">{devShare} {issue.token.symbol}</dd>
                        <dt>{t("Platform Fee ({feePercent})", { feePercent })}</dt>
                        <dd className="mono">{platformFee} {issue.token.symbol}</dd>
                        <dt>{t("Review Timeout")}</dt>
                        <dd className="mono">{t("7 days after the latest submission")}</dd>
                        <dt>{t("Dispute Window")}</dt>
                        <dd className="mono">{t("72 hours evidence window")}</dd>
                      </dl>
                    </div>

                    <div className="banner bn-info" style={{ marginTop: 8 }}>
                      <div>
                        <b>{t("On-chain guarantee:")}</b>{" "}{t("Funds are held in the BloodyRoarEscrow smart contract. Neither the client nor the platform can withdraw unilaterally once funded.")}</div>
                    </div>
                    <details style={{ marginTop: 12 }}>
                      <summary className="cursor-pointer text-sm text-[var(--ink-2)]">{t("Technical details")}</summary>
                      <dl className="kv" style={{ marginTop: 8 }}>
                        <dt>{t("Escrow ID")}</dt>
                        <dd className="mono">BR-{issue.id.slice(0, 12)}</dd>
                        {issue.escrow?.deliveryHash && <><dt>{t("deliveryHash")}</dt><dd className="mono" style={{ wordBreak: "break-all" }}>{issue.escrow.deliveryHash}</dd></>}
                      </dl>
                    </details>
                  </div>
                </section>
              )}
            </div>

            {/* Right Sidebar Column */}
            <aside style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Escrow Lock Card */}
              <section className="escrow" aria-label={t("Escrow summary")}>
                <div className="esc-top">
                  <span className="lab" style={{ color: "var(--gold)" }}>{t("Bounty reward")}</span>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", marginTop: 6 }}>
                    <span className="big mono">{issue.bountyAmount.toLocaleString()}</span>
                    <span className="mono" style={{ color: "var(--gold)" }}>{issue.token.symbol}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-3)]">{t("{feePercent} fee · client pays", { feePercent })}</p>
                </div>

                <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="bd" role="img" aria-label={t("Developer {devShare}, fee {platformFee}, client pays {clientTotal}", { devShare, platformFee, clientTotal })}>
                    <i style={{ flex: 10_000, background: "var(--ok)" }} />
                    <i style={{ flex: PLATFORM_FEE_BPS, background: "var(--ink-3)" }} />
                  </div>
                  <div className="legend">
                    <span><i style={{ background: "var(--ok)" }} />{" "}{t("Developer:")}{" "}<b className="mono">{devShare}</b></span>
                    <span><i style={{ background: "var(--ink-3)" }} />{" "}{t("Fee:")}{" "}<b className="mono">{platformFee}</b></span>
                  </div>
                  <EscrowDeadlines status={issue.status} escrow={issue.escrow?.deliveryDeadline && issue.escrow.reviewDeadline ? { deliveryDeadline: issue.escrow.deliveryDeadline, reviewDeadline: issue.escrow.reviewDeadline, deliveryHash: issue.escrow.deliveryHash ?? null } : null} fundBy={reservationId || (!isClient && issue.status === "AWAITING_FUNDING") ? fundBy : null} />
                  {/* Actions for Developer */}
                  {!user && issue.status === "OPEN" && (
                    <div id="apply" tabIndex={-1} className="scroll-mt-20">
                      <AuthRequiredPanel
                        compact
                        title={t("Ready to apply?")}
                        description={t("Connect your wallet to submit an application.")}
                        actionLabel={t("Connect wallet")}
                      />
                    </div>
                  )}

                  {user && !isClient && !isAdmin && (
                    <>
                      {myApplication && myApplication.status === "PENDING" && (
                        <div
                          style={{
                            padding: 12,
                            background: "var(--surface-2)",
                            borderRadius: 6,
                            border: "1px solid var(--line)",
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--brand)" }}>{t("Applied")}</span>
                            <span className="badge b-open">{t("Pending review")}</span>
                          </div>
                          {myApplication.message && (
                            <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink-2)" }}>{myApplication.message}</p>
                          )}
                          {issue.status === "OPEN" && (
                            <button
                              type="button"
                              className="btn btn-o btn-sm"
                              style={{ alignSelf: "flex-start", marginTop: 4 }}
                              disabled={isWorking}
                              onClick={() => setAsk({ title: t("Withdraw your application?"), text: t("The client can no longer choose you. You can apply again while the bounty is open."), action: t("Withdraw application"), danger: true, run: () => void withdraw(myApplication.id) })}
                            ><Undo2 aria-hidden="true" />{t("Withdraw application")}</button>
                          )}
                        </div>
                      )}

                      {myApplication && myApplication.status === "REJECTED" && (
                        <div
                          style={{
                            padding: 12,
                            background: "var(--surface-2)",
                            borderRadius: 6,
                            border: "1px solid var(--line)",
                          }}
                        >
                          <span className="badge b-closed">{t("Application not selected")}</span>
                        </div>
                      )}

                      {issue.status === "OPEN" && (!myApplication || myApplication.status === "WITHDRAWN") && (
                        <form id="apply" tabIndex={-1} className="scroll-mt-20" onSubmit={apply} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          <FormField label={t("Cover note (optional)")}>
                            <textarea
                              className="inp"
                              rows={3}
                              maxLength={1000}
                              value={applicationText}
                              onChange={(e) => setApplicationText(e.target.value)}
                              placeholder={t("Relevant experience, how you would approach it, your timeline.")}
                            />
                          </FormField>
                          {issue.viewerCapabilities?.similarFixIssueId && (
                            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                              <input type="checkbox" checked={reuseFix} onChange={(e) => setReuseFix(e.target.checked)} />{t("Reuse my fix of issue BR-{id} for {price} ({percent}% of the bounty)", { id: issue.viewerCapabilities.similarFixIssueId.slice(0, 8), price: `${reusePrice} ${issue.token.symbol}`, percent: REUSE_PRICE_BPS / 100 })}</label>
                          )}
                          {issue.viewerCapabilities?.reuseOfferUntil && (
                            <p style={{ fontSize: 13, color: "var(--ink-2)", margin: 0 }} data-testid="reuse-offer-note">
                              {issue.viewerCapabilities.canApply
                                ? t("You fixed a matching issue, so you can apply first until {reuseOfferUntil}.", { reuseOfferUntil: new Date(issue.viewerCapabilities.reuseOfferUntil).toLocaleString(locale) })
                                : t("Reserved for the developer who fixed a matching issue until {reuseOfferUntil}.", { reuseOfferUntil: new Date(issue.viewerCapabilities.reuseOfferUntil).toLocaleString(locale) })}
                            </p>
                          )}
                          <button type="submit" className="btn btn-p" disabled={isWorking || issue.viewerCapabilities?.canApply !== true}>
                            <Send aria-hidden="true" />{" "}{t("Apply to this bounty")}</button>
                          {issue.viewerCapabilities?.canDeclineReuseOffer && (
                            <button type="button" className="btn btn-o btn-sm" disabled={isWorking} onClick={() => setAsk({ title: t("Decline this offer?"), text: t("The bounty opens to everyone and you no longer have priority on it."), action: t("Decline and open to everyone"), danger: true, run: () => void declineReuseOffer() })}><UserX aria-hidden="true" />{t("Decline and open to everyone")}</button>
                          )}
                        </form>
                      )}
                    </>
                  )}

                  {canChat && issue.status === "IN_PROGRESS" && issue.viewerCapabilities?.canDispute && actionOf("raiseDispute") && (
                    <button
                      type="button"
                      className="btn btn-o btn-sm"
                      onClick={() => setShowDisputeForm((val) => !val)}
                    ><Flag aria-hidden="true" />{t("Raise dispute")}</button>
                  )}
                  {canChat && issue.status === "IN_PROGRESS" && issue.viewerCapabilities?.canDispute && actionOf("raiseDispute") && <p style={{ margin: 0, fontSize: 12, color: "var(--ink-2)" }}>{t("Freezes the money until the arbiter decides or you both agree on a split.")}</p>}

                  {disputeConfirm && (
                    <div
                      role="presentation"
                      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
                      onClick={(e) => { if (e.target === e.currentTarget) setDisputeConfirm(false); }}
                      onKeyDown={(e) => { if (e.key === "Escape") setDisputeConfirm(false); }}
                    >
                      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dispute-t">
                        <div className="mh">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <h2 id="dispute-t" style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{t("Freeze escrow and raise dispute")}</h2>
                            <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "2px 0 0" }}>{t("Raising a dispute freezes the escrow. No one can release or claim these funds until it is resolved.")}</p>
                          </div>
                        </div>
                        <div className="mb">
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                            <button type="button" className="btn btn-o btn-sm" ref={cancelDispute} onClick={() => setDisputeConfirm(false)}><X aria-hidden="true" />{t("Cancel")}</button>
                            <button type="button" className="btn btn-bad btn-sm" onClick={() => void raiseDispute()}><Flag aria-hidden="true" />{t("Freeze and raise dispute")}</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {showDisputeForm && (
                    <form onSubmit={(e) => { e.preventDefault(); setDisputeConfirm(true); }} style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                      <FormField label={t("Reason for dispute")} hint={t("At least 20 characters. An arbiter will read this.")} required>
                        <textarea
                          className="inp"
                          rows={4}
                          value={disputeReason}
                          onChange={(e) => setDisputeReason(e.target.value)}
                          required
                          minLength={20}
                          maxLength={5000}
                          placeholder={t("What was agreed, what was delivered, and why it does not meet the terms.")}
                        />
                      </FormField>
                      {evidenceInput(evidenceFiles, setEvidenceFiles)}
                      <button type="submit" className="btn btn-bad btn-sm" disabled={isWorking}><Flag aria-hidden="true" />{t("Confirm dispute")}</button>
                    </form>
                  )}
                </div>
              </section>
              {isClient && (issue.status === "OPEN" || issue.status === "AWAITING_FUNDING") && applications.length > 0 && (
                <section id="applicants" tabIndex={-1} className="card scroll-mt-20">
                  <div className="card-h">
                    <h2>{t("Review Applicants")}</h2>
                    <span className="badge b-open" style={{ marginLeft: "auto" }}>
                      {t("{count} pending", { count: applications.filter((a) => a.status === "PENDING").length })}</span>
                  </div>
                  <div className="card-b">
                    {issue.status === "OPEN" && checkCounts?.approved === 0 && (
                      <p className="mut" style={{ margin: "0 0 12px", fontSize: 12 }}>{t("No approved checks yet. Submissions will be reviewed manually.")}{" "}
                        <button type="button" className="text-[var(--link)] underline" onClick={() => openChecks(sourceReady ? "criteria" : "source")}>{t("Set up checks")}</button>
                      </p>
                    )}
                    {issue.status === "OPEN" && (
                      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--ink-2)", marginBottom: 14 }}>{t("Delivery deadline")}<input
                          type="date"
                          className="inp"
                          style={{ height: 36, fontSize: 13, width: "100%" }}
                          value={deliveryDeadline}
                          min={new Date().toISOString().slice(0, 10)}
                          onChange={(e) => setDeliveryDeadline(e.target.value)}
                        />
                      </label>
                    )}
                    {canFundEscrow && (
                      <button type="button" className="btn btn-o btn-sm" style={{ marginBottom: 12 }} disabled={isWorking} onClick={() => setAsk({ title: t("Cancel this reservation?"), text: t("Cancelling reopens the bounty. No money has moved yet."), action: t("Cancel reservation"), danger: true, run: () => void cancelFunding() })}><X aria-hidden="true" />{t("Cancel reservation")}</button>
                    )}
                    {canFundEscrow && <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--ink-2)" }}>{t("Cancelling reopens the bounty. No money has moved yet.")}</p>}
                    {applications.map((app) => {
                      const selectable = app.status === "PENDING" && issue.status === "OPEN" && issue.viewerCapabilities?.canSelect;
                      const wide = { width: "100%", justifyContent: "center" } as const;
                      return (
                        <div key={app.id} style={{ display: "flex", flexDirection: "column", gap: 12, padding: 14, border: "1px solid var(--line)", borderRadius: 10, background: "var(--surface-2)", marginBottom: 10 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                            <Avatar user={app.developer} size={36} />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                                <Link href={`/users/${app.developer.id}`} className="hover:underline" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{app.developer.name || app.developer.walletAddress.slice(0, 10)}</b></Link>
                                {app.developer.isGithubVerified && <ShieldCheck className="ico" aria-label={t("GitHub verified")} style={{ color: "var(--ok)", width: 15, height: 15, flexShrink: 0 }} />}
                              </div>
                              <span className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                                {t("{score} rep", { score: app.developer.reputationScore })}{!!app.developer.disputesLost && t(app.developer.disputesLost === 1 ? " · {count} dispute lost" : " · {count} disputes lost", { count: app.developer.disputesLost })}
                              </span>
                            </div>
                            {app.status === "REJECTED" && <span className="badge b-closed" style={{ fontSize: 12 }}>{t("Rejected")}</span>}
                            {app.status === "WITHDRAWN" && <span className="badge b-closed" style={{ fontSize: 12 }}>{t("Withdrawn")}</span>}
                          </div>
                          <p style={{ margin: 0, padding: "8px 10px", fontSize: 13, lineHeight: 1.5, color: app.message ? "var(--ink-2)" : "var(--ink-3)", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, overflowWrap: "anywhere" }}>
                            {app.message || t("No cover letter provided.")}
                          </p>
                          {app.reuseOfIssueId && (
                            <p data-testid="reuse-price" style={{ margin: 0, fontSize: 12, color: "var(--ink-2)" }}>{rich("Reuses their fix of {issue}. Bounty {bounty}, reuse price {price}, you deposit {deposit} with the fee.", {
                              issue: <Link href={`/issues/${app.reuseOfIssueId}`}>{t("a similar issue")}</Link>,
                              bounty: <b className="mono">{issue.bountyAmount} {issue.token.symbol}</b>,
                              price: <b className="mono">{reusePrice} {issue.token.symbol}</b>,
                              deposit: <b className="mono">{reuseDeposit} {issue.token.symbol}</b>,
                            })}</p>
                          )}
                          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {selectable && (
                              <button type="button" className="btn btn-p btn-sm" style={wide} disabled={isWorking} onClick={() => setFundConfirm({ applicationId: app.id, raw: app.reuseOfIssueId ? reuseRaw : BigInt(issue.bountyRaw) })}><UserCheck aria-hidden="true" />{t("Select developer")}</button>
                            )}
                            <div style={{ display: "grid", gridTemplateColumns: selectable ? "1fr 1fr" : "1fr", gap: 8 }}>
                              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => { void graphqlRequest<{ openApplicationChat: string }>(`mutation OpenChat($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: app.id }).then((r) => router.push(`/messages?c=${r.openApplicationChat}`)).catch((e) => setError(e.message)); }}><MessageSquare />{t("Message")}</Button>
                              {selectable && (
                                <button type="button" className="btn btn-o btn-sm" style={{ ...wide, color: "var(--bad)", borderColor: "var(--bad)" }} disabled={isWorking} onClick={() => setAsk({ title: t("Reject {name}?", { name: app.developer.name || app.developer.walletAddress.slice(0, 10) }), text: t("They are told they were not selected and cannot apply to this bounty again."), action: t("Reject"), danger: true, run: () => void reject(app.id) })}><UserX aria-hidden="true" />{t("Reject")}</button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Members Panel */}
              <section className="panel">
                <div className="panel-h">{t("Members")}</div>
                <div className="panel-b members">
                  <div className="mem">
                    <span className="av av1">{(issue.client.name || "CL").slice(0, 2).toUpperCase()}</span>
                    <span style={{ fontSize: 13 }}>
                      <Link href={`/users/${issue.client.id}`} className="hover:underline"><b>{issue.client.name || t("Client")}</b></Link>{" "}
                      <span style={{ color: "var(--ink-3)" }}>· {t("client")}</span>
                    </span>
                  </div>

                  {issue.developer && (
                    <div className="mem">
                      <span className="av av2">{(issue.developer.name || issue.developer.walletAddress.slice(2, 4)).slice(0, 2).toUpperCase()}</span>
                      <span style={{ fontSize: 13 }}>
                        <Link href={`/users/${issue.developer.id}`} className="hover:underline"><b>{issue.developer.name || issue.developer.walletAddress.slice(0, 8)}</b></Link>{" "}
                        <span style={{ color: "var(--ink-3)" }}>· {t("developer")}</span>
                      </span>
                    </div>
                  )}

                  <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "4px 0 0 0" }}>{t("The arbiter enters this workroom only if a dispute is formally submitted.")}</p>
                </div>
              </section>

              {/* What you are agreeing to */}
              <section className="panel note">
                <div className="panel-h">{t("Escrow agreement")}</div>
                <div className="panel-b">
                  <ol className="steps">
                    <li><b>{t("24 h")}</b>{" "}{t("client funding reservation")}</li>
                    <li><b>{t("7 days")}</b>{" "}{t("review window after the latest submission")}</li>
                    <li><b>{t("72 h")}</b>{" "}{t("dispute evidence submission")}</li>
                    <li><b>{t("Reuse")}</b>{" "}{t("the developer keeps a non-exclusive licence to reuse their fix")}</li>
                  </ol>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}
