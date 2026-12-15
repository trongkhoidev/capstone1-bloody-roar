"use client";

import { useToastState } from "@/lib/toast";
import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import Link from "next/link";
import { DescriptionMarkdown } from "@/components/ui/description-markdown";
import { useRouter } from "next/navigation";
import { issueStatus } from "@/lib/issue-status";
import { canWriteIssueChat } from "@/lib/chat-access";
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
      escrow { amountRaw deliveryDeadline reviewDeadline deliveryHash }
      reservation @include(if: $initial) { id status amountRaw expiresAt }
      ownerApplications @include(if: $includeApplications) {
        id status message createdAt reuseOfIssueId
        developer { id name avatar walletAddress reputationScore disputesLost isGithubVerified skills }
      }
      viewerApplication @include(if: $includeApplications) { id status message }
      viewerSubmissions @include(if: $initial) {
        id status onChain deliveryHash description pullRequestUrl submittedAt reviewedAt reviewNotes developer { name walletAddress }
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
      escrow { availableActions { action reasonDisabled } }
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
const CREATE_EVIDENCE = `mutation CreateEvidence($issue: ID!, $statement: String!, $files: [ID!]) { createEvidenceManifest(issueId: $issue, statement: $statement, attachmentIds: $files) { id } }`;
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
const SUBMISSIONS_QUERY = `query TaskSubmissions($issueId: String!) { submissions(issueId: $issueId) { id status onChain deliveryHash description pullRequestUrl submittedAt reviewedAt reviewNotes developer { name walletAddress } } }`;

const recordView = (id: string) =>
  graphqlRequest("mutation RecordIssueView($id: ID!) { recordIssueView(issueId: $id) }", { id }).catch(() => undefined);

type PreparedStep = { intentId: string; method: string; contractAddress: string; data: string; value: string; expiresAt?: string };

const DETAIL_TABS = ["overview", "delivery", "chat", "escrow"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

type ReservationRow = { id: string; status: string; chainId: number; contractAddress: string; tokenAddress: string; escrowKey: string; termsHash: string; amountRaw: string; deliveryDeadline: string; clientWallet: string; developerWallet: string };

type ViewerCapabilities = { canApply?: boolean; canSelect: boolean; canFund: boolean; canSubmit: boolean; canRelease: boolean; canRequestChanges: boolean; canDispute: boolean; canProposeSettlement: boolean; canRevokeSettlement: boolean; canAcceptSettlement: boolean; canSubmitEvidence: boolean; canChallengeRuling: boolean; canFinalizeRuling: boolean; canFinalizeArbiterTimeoutSplit: boolean; canClaimMissedDeliveryRefund: boolean; canClaimReviewTimeout: boolean; similarFixIssueId?: string | null; canDeclineReuseOffer?: boolean; reuseOfferUntil?: string | null };
type IssueDetail = IssueItem & { commentCount: number; noExecutableTests: boolean; githubRepo?: string | null; bountyRaw: string; bountyDecimals: number; clientId: string; developerId?: string | null; developer?: IssueItem["client"] | null; viewerCapabilities?: ViewerCapabilities | null; escrow?: { amountRaw?: string; deliveryDeadline?: string; reviewDeadline?: string; deliveryHash?: string | null; availableActions?: Array<{ action: string; reasonDisabled: string | null }> } | null };
type Application = { id: string; status: string; message?: string | null; createdAt: string; reuseOfIssueId?: string | null; developer: IssueItem["client"] & { skills?: string[]; disputesLost?: number } };

type DetailResponse = { issue: (Omit<IssueDetail, "bountyAmount" | "bountyRaw" | "bountyDecimals"> & {
  bountyAmount: { formatted: string; raw: string; decimals: number };
  reservation?: (Pick<ReservationRow, "id" | "status"> & { amountRaw?: string; expiresAt?: string }) | null;
  ownerApplications?: Application[];
  viewerApplication?: { id: string; status: string; message?: string | null } | null;
  viewerSubmissions?: Submission[];
}) | null };

type Submission = { id: string; status: string; onChain: boolean; deliveryHash?: string | null; description?: string | null; pullRequestUrl?: string | null; submittedAt: string; reviewedAt?: string | null; reviewNotes?: string | null; developer: { name?: string | null; walletAddress: string } };
type SubmissionResponse = { submissions: Submission[] };

const CATEGORY_LABELS: Record<string, string> = {
  BUG_FIX: "Bug fix", FEATURE: "Feature", SMART_CONTRACT: "Smart contract", AUDIT: "Security & audit",
  UI_UX: "Frontend & design", DATA_SCIENCE: "AI & data", DEVOPS: "DevOps", DOCUMENTATION: "Documentation", OTHER: "Other",
};

export function IssueDetailView({ issueId, discussion }: { issueId: string; discussion?: string | undefined }) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const currentView = useRef({ issueId, userId: user?.id });
  currentView.current = { issueId, userId: user?.id };
  const actionRequest = useRef(0);
  const { theme } = useUiPreferences();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [applicationText, setApplicationText] = useState("");
  const [reuseFix, setReuseFix] = useState(false);
  const [reservedRaw, setReservedRaw] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [fundBy, setFundBy] = useState<string | null>(null);
  const [settlementPercent, setSettlementPercent] = useState("50");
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
  const [preparedSubmit, setPreparedSubmit] = useState<PreparedStep | null>(null);
  const [txIntents, setTxIntents] = useState<string[] | null>(null);
  const [disputeConfirm, setDisputeConfirm] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState<Submission | null>(null);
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
  useEffect(() => { setSeenLatestId(null); setDeliveryChanged(false); setReleaseTarget(null); setDisputeConfirm(false); }, [issueId]);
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
  const reasonLine = (name: string) => { const reason = actionOf(name)?.reasonDisabled; return reason ? <p className="mut" style={{ fontSize: 12 }}>{reason}</p> : null; };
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
  useEffect(() => { setDraftId(null); setTestsPassed(false); setPreparedSubmit(null); }, [issueId, deliveryDescription, pullRequestUrl, commitSha, deliveryFiles]);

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

  const submitDelivery = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!preparedSubmit) return;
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
      setNotice(`${action.label}: sent on-chain.`);
      awaitChain();
    } catch (reason) { setError(reason instanceof Error ? reason.message : `Could not ${action.label.toLowerCase()}.`); }
    finally { setIsWorking(false); }
  };

  const submitCounterpartyEvidence = async (event: React.FormEvent) => {
    event.preventDefault(); setIsWorking(true); setError(null); setNotice(null);
    try {
      const evidence = await graphqlRequest<{ createEvidenceManifest: { id: string } }>(CREATE_EVIDENCE, { issue: issueId, statement: counterStatement.trim(), files: [] });
      const prepared = await graphqlRequest<{ prepareSubmitCounterpartyEvidence: PreparedStep }>(SUBMIT_COUNTERPARTY, { issue: issueId, manifest: evidence.createEvidenceManifest.id });
      await sendTracked([prepared.prepareSubmitCounterpartyEvidence]);
      setCounterStatement(""); setNotice("Counterparty evidence sent on-chain."); awaitChain();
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
      setNotice("Task updated successfully.");
      setIsEditing(false);
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update task."); }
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
      if (!reservation) throw new Error("No funding reservation is waiting for this task.");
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
    if (!window.confirm("Cancel this open bounty? This cannot be undone. Funded bounties cannot be cancelled here; funds must be handled through escrow.")) return;
    setIsWorking(true); setError(null);
    try { await graphqlRequest(CANCEL_MUTATION, { id: issueId }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not cancel bounty."); }
    finally { setIsWorking(false); }
  };

  const raiseDispute = async () => {
    setDisputeConfirm(false); setIsWorking(true); setError(null); setNotice(null);
    try {
      const evidence = await graphqlRequest<{ createEvidenceManifest: { id: string } }>(CREATE_EVIDENCE, { issue: issueId, statement: disputeReason.trim(), files: evidenceFiles });
      const prepared = await graphqlRequest<{ prepareRaiseDispute: PreparedStep }>(PREPARE_RAISE_DISPUTE, { issue: issueId, manifest: evidence.createEvidenceManifest.id });
      await sendTracked([prepared.prepareRaiseDispute]);
      setNotice("Dispute opened on-chain. The arbiter will review the evidence.");
      setShowDisputeForm(false); setDisputeReason(""); setEvidenceFiles([]); setUploadStatus(null); awaitChain();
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
        {error && <p className="mt-4 text-sm" style={{ color: "var(--bad)" }}>{error}</p>}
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
          {version === undefined ? "Test draft" : `Delivery v${version}`}
        </span>
        <span className={version === undefined ? "badge b-mut" : "badge b-open"}>{sub.status.replaceAll("_", " ")}</span>
      </div>
      {sub.deliveryHash && (
        <p className="mono" style={{ margin: 0, fontSize: 12, color: "var(--ink-3)", wordBreak: "break-all" }}>
          deliveryHash <span style={{ color: "var(--ink-2)" }}>{sub.deliveryHash}</span>
        </p>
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

      {requiresTests && <>
        <TestRunPanel issueId={issueId} submissionId={sub.id} />
        <p className="mut" style={{ margin: 0, fontSize: 12 }}>Automated checks are a signal, not a guarantee.</p>
      </>}
      {sub.reviewNotes && (
        <div style={{ background: "var(--surface-2)", padding: 10, borderRadius: 6, fontSize: 12.5, color: "var(--ink-2)" }}>
          <b>Review notes:</b> {sub.reviewNotes}
        </div>
      )}

      {isClient && issue.status === "IN_PROGRESS" && issue.viewerCapabilities?.canRelease && actionOf("releaseFunds") && (sub.status === "SUBMITTED" || sub.status === "UNDER_REVIEW") && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <FormField label="Review notes" hint="Shown to the developer. Be specific when requesting changes.">
            <textarea
              className="inp"
              rows={3}
              maxLength={2000}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="e.g. Looks good, but please add a test for the zero-balance case."
            />
          </FormField>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-o btn-sm"
              disabled={isWorking}
              onClick={() => void reviewDelivery(sub.id, false)}
            ><PencilLine aria-hidden="true" />
              Request changes
            </button>
            <button
              type="button"
              className="btn btn-ok btn-sm"
              disabled={isWorking || newVersion || !actionEnabled("releaseFunds") || !sub.deliveryHash}
              title={actionOf("releaseFunds")?.reasonDisabled ?? undefined}
              onClick={() => setReleaseTarget(sub)}
            ><HandCoins aria-hidden="true" />
              Release
            </button>
            {reasonLine("releaseFunds")}
          </div>
          <p className="mut" style={{ margin: 0, fontSize: 12 }}>Change requests are saved on Bloody-Roar only. Nothing is sent on-chain.</p>
        </div>
      )}
    </div>
  );

  return (
    <div className={`br ${theme === "dark" ? "dark" : ""}`}>
      <main className="wrap">
        <div className="content" style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 16 }}>
          {actionsUnavailable && <div role="status" className="flex items-center gap-3 text-sm">
            <span>Bounty actions could not be loaded.</span>
            <Button variant="outline" size="sm" onClick={() => void load()}><RotateCw />Try again</Button>
          </div>}
          {/* Breadcrumbs */}
          <div style={{ fontSize: "12.5px", color: "var(--ink-3)" }}>
            <Link href="/marketplace" style={{ color: "var(--ink-2)", display: "inline-flex", alignItems: "center", gap: 4 }}>
              <ArrowLeft style={{ width: 13, height: 13 }} /> Bounties
            </Link>{" "}
            / <span className="mono">BR-{issue.id.slice(0, 8)}</span>
          </div>

          <header className="dh">
            <div className="dh-title">
              <h1 className="h1">{issue.title}</h1>
              <span className={`badge ${statusInfo.badge}`}>{statusInfo.label}</span>
            </div>
            <div className="dh-meta">
              <span>Client <Link href={`/users/${issue.client.id}`} className="hover:underline"><b>{issue.client.name || "Client"}</b></Link></span>
              <span>
                {issue.developer ? (
                  <>Developer <Link href={`/users/${issue.developer.id}`} className="hover:underline"><b>{issue.developer.name || issue.developer.walletAddress.slice(0, 8)}</b></Link></>
                ) : (
                  "Accepting applications"
                )}
              </span>
              <span>Posted <b>{new Date(issue.createdAt).toLocaleDateString()}</b></span>
              <span><Eye className="ico" aria-hidden /> <b className="mono">{issue.viewCount}</b> views</span>
              <span><Users className="ico" aria-hidden /> <b className="mono">{issue.applicationCount ?? applications.length}</b> applicants</span>
              <span><Clock className="ico" aria-hidden /> Deadline <b>{issue.expiresAt ? new Date(issue.expiresAt).toLocaleDateString() : "Flexible"}</b></span>
              {issue.viewerCapabilities?.similarFixIssueId && (
                <Link href={`/issues/${issue.viewerCapabilities.similarFixIssueId}`} className="cd" data-testid="similar-fix-label">
                  You fixed a similar problem
                </Link>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn btn-o btn-sm" onClick={() => {
                openTab("overview");
                setDiscussionFocus({ notificationIds: unreadDiscussionIds });
              }}>
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                Discussion ({discussionCount ?? issue.commentCount ?? 0})
                {unreadDiscussionIds.length > 0 && <span className="badge b-info">{unreadDiscussionIds.length} new</span>}
              </button>
              {canEditBounty && (
                <details ref={bountyMenu} className="relative ml-auto">
                  <summary aria-label="Manage bounty" className="btn btn-o btn-sm list-none cursor-pointer [&::-webkit-details-marker]:hidden">
                    <Ellipsis className="h-4 w-4" aria-hidden="true" />
                  </summary>
                  <div className="absolute right-0 z-20 mt-2 grid w-48 gap-1 rounded-md border border-[var(--line)] bg-[var(--surface)] p-1 shadow-lg [&>button]:flex [&>button]:items-center [&>button]:gap-2 [&>button>svg]:size-4 [&>button]:shrink-0 [&>button]:rounded [&>button]:px-3 [&>button]:py-2 [&>button]:text-left [&>button]:text-sm [&>button:hover]:bg-[var(--surface-2)] [&>button:disabled]:opacity-50">
                    <button type="button" disabled={isWorking} onClick={startEditing}><Pencil aria-hidden="true" />Edit bounty</button>
                    <button type="button" onClick={() => {
                      if (bountyMenu.current) bountyMenu.current.open = false;
                      openChecks();
                    }}><GitBranch aria-hidden="true" />Manage source &amp; checks</button>
                    <button type="button" onClick={() => {
                      if (bountyMenu.current) bountyMenu.current.open = false;
                      setScopeRequest((count) => count + 1);
                      openChecks();
                    }}><ScanSearch aria-hidden="true" />Check my scope</button>
                    <button type="button" className="border-t border-[var(--line)] text-[var(--bad)]" disabled={isWorking} onClick={() => {
                      if (bountyMenu.current) bountyMenu.current.open = false;
                      bountyMenu.current?.querySelector("summary")?.focus();
                      void cancel();
                    }}><CircleX aria-hidden="true" />Cancel bounty</button>
                  </div>
                </details>
              )}
            </div>
          </header>

          {issue.noExecutableTests === true && !isClient && (
            <aside role="alert" aria-label="Automated checks warning" style={{ display: "flex", gap: 12, padding: 18, borderRadius: 10, border: "1px solid var(--gold-line)", background: "var(--warn-bg)", color: "var(--warn)" }}>
              <AlertTriangle aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0 }} />
              <div>
                <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>This bounty has no automated checks.</p>
                <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.5 }}>No automated patch checks or secret screening are enforced for this bounty.</p>
              </div>
            </aside>
          )}

          {/* Tabs */}
          <div className="tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              className={activeTab === "overview" ? "on" : ""}
              onClick={() => openTab("overview")}
            ><FileText aria-hidden="true" />
              Overview &amp; Scope
            </button>
            <button
              type="button"
              role="tab"
              id="workroom-delivery-tab"
              aria-selected={activeTab === "delivery"}
              className={activeTab === "delivery" ? "on" : ""}
              onClick={() => openTab("delivery")}
            ><Package aria-hidden="true" />
              Delivery &amp; Submissions {submissions.length > 0 && <span className="mono">({submissions.length})</span>}
            </button>
            {canChat && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "chat"}
                className={activeTab === "chat" ? "on" : ""}
                onClick={() => openTab("chat")}
              ><MessageSquare aria-hidden="true" />
                Bounty Chat
                {chatUnread > 0 && (
                  <span className="tab-badge" aria-label={`${chatUnread} unread messages`}>{chatUnread > 99 ? "99+" : chatUnread}</span>
                )}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "escrow"}
              className={activeTab === "escrow" ? "on" : ""}
              onClick={() => openTab("escrow")}
            ><Lock aria-hidden="true" />
              Escrow terms
            </button>
          </div>

          {/* Notices & Banners */}
          {txIntents ? <TransactionStatus intentIds={txIntents} onSettled={onTxSettled} /> : chainPending && <div className="banner bn-info"><div>Waiting for chain confirmation</div></div>}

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
                        <h2 ref={editHeading} tabIndex={-1}>Edit Bounty</h2>
                        <button type="button" className="btn btn-o btn-sm" onClick={() => setIsEditing(false)}><X aria-hidden="true" />
                          Cancel
                        </button>
                      </div>
                      <div className="card-b">
                        <form onSubmit={updateTask} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <FormField label="Title" required>
                            <input
                              type="text"
                              className="inp"
                              value={editTitle}
                              maxLength={120}
                              placeholder="e.g. Fix reentrancy in StakingVault.withdraw()"
                              onChange={(e) => setEditTitle(e.target.value)}
                              required
                            />
                          </FormField>
                          <FormField label="Category" {...(editCategory !== issue.category ? { hint: "Changing the category unapproves every criterion." } : {})}>
                            <select
                              className="inp"
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                            >
                              {Object.keys(CATEGORY_LABELS).map((cat) => (
                                <option key={cat} value={cat}>
                                  {CATEGORY_LABELS[cat] ?? cat}
                                </option>
                              ))}
                            </select>
                          </FormField>
                          <FormField label={`Bounty amount (${issue.token.symbol})`} required>
                            <input
                              type="number"
                              className="inp"
                              value={editBounty}
                              onChange={(e) => setEditBounty(Number(e.target.value))}
                              min={1}
                              required
                            />
                          </FormField>
                          <FormField label="Description" hint="Markdown supported. Describe the problem and the acceptance criteria." required>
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
                            <button type="button" className="btn btn-o" onClick={() => setIsEditing(false)}><X aria-hidden="true" />
                              Cancel
                            </button>
                            <button type="submit" className="btn btn-p" disabled={isWorking}><Save aria-hidden="true" />
                              Save changes
                            </button>
                          </div>
                        </form>
                      </div>
                    </section>
                  ) : (
                    <section className="card">
                      <div className="card-h">
                        <h2>Description</h2>
                        <span className="badge b-info" style={{ marginLeft: "auto" }}>
                          {CATEGORY_LABELS[issue.category] ?? issue.category}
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
                        <h2>Submit your delivery</h2>
                        <span className="badge b-prog" style={{ marginLeft: "auto" }}>Awaiting submission</span>
                      </div>
                      <div className="card-b">
                        <p style={{ color: "var(--ink-2)", fontSize: "13px", margin: 0 }}>
                          Submit your pull request link and verification notes. The client will review against the contract terms.
                        </p>
                        <form onSubmit={submitDelivery} aria-label="Submit your delivery" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <ol className="stepper" aria-label="Submission steps">
                            {deliverySteps.map((step, index) => (
                              <li key={step.label} className={step.done ? "done" : index === currentStep ? "on" : ""}><span className="n mono">{index + 1}</span>{step.label}</li>
                            ))}
                          </ol>
                          <FormField label="Summary of changes" hint="What changed and how the client can verify it.">
                            <textarea
                              aria-label="Summary of changes"
                              className="inp"
                              rows={4}
                              maxLength={4000}
                              value={deliveryDescription}
                              onChange={(e) => setDeliveryDescription(e.target.value)}
                              placeholder="e.g. Added a reentrancy guard to withdraw(). Run `bun run contracts:test` to verify."
                            />
                          </FormField>
                          <div className="two">
                            <FormField label="Pull request URL">
                              <input
                                type="url"
                                className="inp"
                                value={pullRequestUrl}
                                onChange={(e) => setPullRequestUrl(e.target.value)}
                                placeholder="https://github.com/org/repo/pull/123"
                              />
                            </FormField>
                            <FormField label="Commit SHA (optional)">
                              <input
                                className="inp"
                                value={commitSha}
                                onChange={(e) => setCommitSha(e.target.value)}
                                maxLength={64}
                                placeholder="e.g. 9fceb02"
                              />
                            </FormField>
                          </div>
                          <FormField label="Attach files (optional)" hint="Up to 50 MB each.">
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
                            {deliveryFiles.length > 0 && <span className="mut"> {deliveryFiles.length} file(s) attached</span>}
                          </FormField>
                          {uploadStatus && <p className="mut" style={{ fontSize: 12 }}>{uploadStatus}</p>}
                          {requiresTests && <>
                            <Button type="button" variant="outline" style={{ alignSelf: "flex-start" }} disabled={isWorking || !hasDelivery} onClick={() => { setIsWorking(true); void saveDraft().catch((e) => setError(e.message)).finally(() => setIsWorking(false)); }}><Save />Save draft to run tests</Button>
                            {draftId && <TestRunPanel key={`${draftId}:${draftSaves}`} issueId={issueId} submissionId={draftId} canRun onPassed={setTestsPassed} />}
                            {!testsPassed && <p className="text-sm">Pass the approved tests on this draft before you prepare the submission.</p>}
                          </>}
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              className="btn btn-o"
                              disabled={isWorking || !hasDelivery || Boolean(preparedSubmit) || (requiresTests && (!draftId || !testsPassed)) || !actionEnabled("submitWork")}
                              title={actionOf("submitWork")?.reasonDisabled ?? undefined}
                              onClick={() => void prepareDelivery()}
                            ><PackageCheck aria-hidden="true" />
                              Prepare submission
                            </button>
                            <button type="submit" className="btn btn-p" disabled={isWorking || !preparedSubmit}><Send aria-hidden="true" />
                              Submit for review
                            </button>
                          </div>
                          {preparedSubmit && <p className="banner bn-warn" style={{ margin: 0 }}>You cannot change this delivery after you sign.</p>}
                          {reasonLine("submitWork")}
                        </form>
                      </div>
                    </section>
                  )}

                  {/* Submissions list */}
                  <section className="card">
                    <div className="card-h">
                      <h2>Work Submissions</h2>
                      <span className="badge b-mut" style={{ marginLeft: "auto" }}>{submissions.length} total</span>
                    </div>
                    <div className="card-b">
                      {newVersion && (
                        <div className="banner bn-warn" role="alert">
                          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                            <b>The developer submitted a new version. Review it before releasing.</b>
                            <button type="button" className="btn btn-o btn-sm" onClick={openNewVersion}><ExternalLink aria-hidden="true" />Open the new version</button>
                          </div>
                        </div>
                      )}
                      {submissions.length === 0 ? (
                        <p style={{ color: "var(--ink-3)", margin: 0 }}>No delivery submitted yet.</p>
                      ) : (
                        <>
                          {deliveries.map((sub, idx) => renderSubmission(sub, deliveries.length - idx))}
                          {testDrafts.length > 0 && <details>
                            <summary className="cursor-pointer text-sm text-[var(--ink-2)]">Earlier test drafts (<span className="mono">{testDrafts.length}</span>)</summary>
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
                            <h2 id="release-t" style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Release payment</h2>
                            <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "2px 0 0" }}>You are approving this exact delivery. A release cannot be undone.</p>
                          </div>
                        </div>
                        <div className="mb">
                          <dl className="kv">
                            <dt>Delivery</dt><dd className="mono">{`${releaseTarget.deliveryHash.slice(0, 10)}…${releaseTarget.deliveryHash.slice(-6)}`}</dd>
                            <dt>Developer receives</dt><dd className="mono" data-testid="release-developer">{devShare} {issue.token.symbol}</dd>
                            <dt>Platform fee ({feePercent})</dt><dd className="mono" data-testid="release-fee">{platformFee} {issue.token.symbol}</dd>
                            <dt>Paid from your escrow</dt><dd className="mono" data-testid="release-total">{clientTotal} {issue.token.symbol}</dd>
                          </dl>
                          {newVersion && <p className="banner bn-warn" style={{ margin: 0 }}>A newer version was submitted. Cancel and review it first.</p>}
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                            <button type="button" className="btn btn-o btn-sm" ref={cancelRelease} onClick={() => setReleaseTarget(null)}><X aria-hidden="true" />Cancel</button>
                            <button type="button" className="btn btn-ok btn-sm" disabled={newVersion} onClick={confirmRelease}><HandCoins aria-hidden="true" />Confirm release</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 3: CHAT */}
              {escrowCardVisible && (
                <section className="card">
                  <div className="card-h"><h2>Escrow actions</h2></div>
                  <div className="card-b" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {ESCROW_ACTIONS.filter((action) => issue.viewerCapabilities?.[action.flag] && actionOf(action.action)).map((action) => {
                      const disabled = isWorking || !actionEnabled(action.action);
                      const reason = actionOf(action.action)?.reasonDisabled;
                      return action.needsPercent ? (
                        <div key={action.flag} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <input className="inp" type="number" min={0} max={100} step="0.01" style={{ height: 32, width: 90, fontSize: 12 }} value={settlementPercent} onChange={(e) => setSettlementPercent(e.target.value)} aria-label="Client share (%)" />
                          <button type="button" className="btn btn-o btn-sm" disabled={disabled} title={reason ?? undefined} onClick={() => void runEscrowAction(action, settlementPercent)}><action.icon aria-hidden="true" />{action.label}</button>
                          {reason && <span className="mut" style={{ fontSize: 12 }}>{reason}</span>}
                        </div>
                      ) : (
                        <div key={action.flag} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <button type="button" className="btn btn-o btn-sm" disabled={disabled} title={reason ?? undefined} onClick={() => void runEscrowAction(action)}><action.icon aria-hidden="true" />{action.label}</button>
                          {reason && <span className="mut" style={{ fontSize: 12 }}>{reason}</span>}
                        </div>
                      );
                    })}
                    {issue.viewerCapabilities?.canSubmitEvidence && (
                      <form onSubmit={submitCounterpartyEvidence} style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
                        <FormField label="Your statement" hint="At least 10 characters. Be specific and factual." required>
                          <textarea className="inp" rows={4} minLength={10} maxLength={5000} required value={counterStatement} onChange={(e) => setCounterStatement(e.target.value)} placeholder="Explain your side of the dispute and what the evidence shows." />
                        </FormField>
                        <button type="submit" className="btn btn-o btn-sm" disabled={isWorking || counterStatement.trim().length < 10}><FileUp aria-hidden="true" />Submit counterparty evidence</button>
                      </form>
                    )}
                  </div>
                </section>
              )}
              {isClient && issue.status === "COMPLETED" && (
                <section className="card">
                  <div className="card-h"><h2>Review the developer</h2></div>
                  <form onSubmit={submitReview} className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <FormField label="Rating">
                      <select className="inp" value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))}>
                        {[5, 4, 3, 2, 1].map((stars) => <option key={stars} value={stars}>{stars} {stars === 1 ? "star" : "stars"}</option>)}
                      </select>
                    </FormField>
                    <FormField label="Comment (optional)">
                      <textarea className="inp" rows={3} maxLength={2000} value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} placeholder="How was working with this developer? Quality, communication, speed." />
                    </FormField>
                    <button type="submit" className="btn btn-p btn-sm" disabled={isWorking}><Star aria-hidden="true" />Submit review</button>
                  </form>
                </section>
              )}
              {activeTab === "chat" && canChat && issue.developerId && (
                <section className="card">
                  <div className="card-h">
                    <h2>Bounty Room</h2>
                    <span style={{ fontSize: "12px", color: "var(--ink-3)", marginLeft: "auto" }}>
                      Encrypted &amp; AI-guarded communication
                    </span>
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
                  <div className="card-h"><h2>Bounty Room</h2></div>
                  <div className="card-b" style={{ color: "var(--ink-2)" }}>
                    {isClient ? "The room opens once you select a developer from the applicants." : "The room opens once the client selects you."}
                  </div>
                </section>
              )}

              {/* TAB 4: ESCROW TERMS */}
              {activeTab === "escrow" && (
                <section className="card">
                  <div className="card-h">
                    <h2>Escrow terms</h2>
                  </div>
                  <div className="card-b">
                    <div className="calldata">
                      <dl className="kv">
                        <dt>Escrow ID</dt>
                        <dd className="mono">BR-{issue.id.slice(0, 12)}</dd>
                        <dt>Total Locked (client pays)</dt>
                        <dd className="mono" style={{ color: "var(--gold)", fontWeight: 600 }}>
                          {clientTotal} {issue.token.symbol}
                        </dd>
                        <dt>Developer Net</dt>
                        <dd className="mono">{devShare} {issue.token.symbol}</dd>
                        <dt>Platform Fee ({feePercent})</dt>
                        <dd className="mono">{platformFee} {issue.token.symbol}</dd>
                        <dt>Review Timeout</dt>
                        <dd className="mono">7 days after the latest submission</dd>
                        <dt>Dispute Window</dt>
                        <dd className="mono">72 hours evidence window</dd>
                      </dl>
                    </div>

                    <div className="banner bn-info" style={{ marginTop: 8 }}>
                      <div>
                        <b>On-chain guarantee:</b> Funds are held in the BloodyRoarEscrow smart contract. Neither
                        the client nor the platform can withdraw unilaterally once funded.
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>

            {/* Right Sidebar Column */}
            <aside style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Escrow Lock Card */}
              <section className="escrow" aria-label="Escrow summary">
                <div className="esc-top">
                  <span className="lab" style={{ color: "var(--gold)" }}>Bounty reward</span>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", marginTop: 6 }}>
                    <span className="big mono">{issue.bountyAmount.toLocaleString()}</span>
                    <span className="mono" style={{ color: "var(--gold)" }}>{issue.token.symbol}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-3)]">{feePercent} fee · client pays</p>
                </div>

                <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="bd" role="img" aria-label={`Developer ${devShare}, fee ${platformFee}, client pays ${clientTotal}`}>
                    <i style={{ flex: 10_000, background: "var(--ok)" }} />
                    <i style={{ flex: PLATFORM_FEE_BPS, background: "var(--ink-3)" }} />
                  </div>
                  <div className="legend">
                    <span><i style={{ background: "var(--ok)" }} /> Developer: <b className="mono">{devShare}</b></span>
                    <span><i style={{ background: "var(--ink-3)" }} /> Fee: <b className="mono">{platformFee}</b></span>
                  </div>
                  <EscrowDeadlines status={issue.status} escrow={issue.escrow?.deliveryDeadline && issue.escrow.reviewDeadline ? { deliveryDeadline: issue.escrow.deliveryDeadline, reviewDeadline: issue.escrow.reviewDeadline, deliveryHash: issue.escrow.deliveryHash ?? null } : null} fundBy={reservationId ? fundBy : null} />
                  {canFundEscrow && <button type="button" className="btn btn-p" disabled={isWorking} onClick={() => void fundEscrow()}><Lock aria-hidden="true" />Fund escrow</button>}
                  {canReviewDelivery && <button type="button" className="btn btn-p" onClick={() => {
                    openTab("delivery");
                    requestAnimationFrame(() => document.getElementById("workroom-delivery-tab")?.focus());
                  }}><ClipboardCheck aria-hidden="true" />Review delivery</button>}

                  {/* Actions for Developer */}
                  {!user && issue.status === "OPEN" && (
                    <AuthRequiredPanel
                      compact
                      title="Ready to apply?"
                      description="Connect your wallet to submit an application."
                      actionLabel="Connect wallet"
                    />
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
                            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--brand)" }}>
                              Applied
                            </span>
                            <span className="badge b-open">Pending review</span>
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
                              onClick={() => void withdraw(myApplication.id)}
                            ><Undo2 aria-hidden="true" />
                              Withdraw application
                            </button>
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
                          <span className="badge b-closed">Application not selected</span>
                        </div>
                      )}

                      {issue.status === "OPEN" && (!myApplication || myApplication.status === "WITHDRAWN") && (
                        <form id="apply" onSubmit={apply} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          <FormField label="Cover note (optional)">
                            <textarea
                              className="inp"
                              rows={3}
                              maxLength={1000}
                              value={applicationText}
                              onChange={(e) => setApplicationText(e.target.value)}
                              placeholder="Relevant experience, how you would approach it, your timeline."
                            />
                          </FormField>
                          {issue.viewerCapabilities?.similarFixIssueId && (
                            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                              <input type="checkbox" checked={reuseFix} onChange={(e) => setReuseFix(e.target.checked)} />
                              Reuse my fix of issue BR-{issue.viewerCapabilities.similarFixIssueId.slice(0, 8)} for {reusePrice} {issue.token.symbol} ({REUSE_PRICE_BPS / 100}% of the bounty)
                            </label>
                          )}
                          {issue.viewerCapabilities?.reuseOfferUntil && (
                            <p style={{ fontSize: 13, color: "var(--ink-2)", margin: 0 }} data-testid="reuse-offer-note">
                              {issue.viewerCapabilities.canApply
                                ? `You fixed a matching issue, so you can apply first until ${new Date(issue.viewerCapabilities.reuseOfferUntil).toLocaleString()}.`
                                : `Reserved for the developer who fixed a matching issue until ${new Date(issue.viewerCapabilities.reuseOfferUntil).toLocaleString()}.`}
                            </p>
                          )}
                          <button type="submit" className="btn btn-p" disabled={isWorking || issue.viewerCapabilities?.canApply !== true}>
                            <Send aria-hidden="true" /> Apply to this task
                          </button>
                          {issue.viewerCapabilities?.canDeclineReuseOffer && (
                            <button type="button" className="btn btn-o btn-sm" disabled={isWorking} onClick={declineReuseOffer}><UserX aria-hidden="true" />
                              Decline and open to everyone
                            </button>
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
                    ><Flag aria-hidden="true" />
                      Raise dispute
                    </button>
                  )}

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
                            <h2 id="dispute-t" style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Freeze escrow and raise dispute</h2>
                            <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "2px 0 0" }}>Raising a dispute freezes the escrow. No one can release or claim these funds until it is resolved.</p>
                          </div>
                        </div>
                        <div className="mb">
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                            <button type="button" className="btn btn-o btn-sm" ref={cancelDispute} onClick={() => setDisputeConfirm(false)}><X aria-hidden="true" />Cancel</button>
                            <button type="button" className="btn btn-bad btn-sm" onClick={() => void raiseDispute()}><Flag aria-hidden="true" />Freeze and raise dispute</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {showDisputeForm && (
                    <form onSubmit={(e) => { e.preventDefault(); setDisputeConfirm(true); }} style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                      <FormField label="Reason for dispute" hint="At least 20 characters. An arbiter will read this." required>
                        <textarea
                          className="inp"
                          rows={4}
                          value={disputeReason}
                          onChange={(e) => setDisputeReason(e.target.value)}
                          required
                          minLength={20}
                          maxLength={5000}
                          placeholder="What was agreed, what was delivered, and why it does not meet the terms."
                        />
                      </FormField>
                      <FormField label="Evidence files (optional)">
                        <input
                          type="file"
                          multiple
                          style={{ display: "block", marginTop: 6, fontSize: 12 }}
                          disabled={isWorking}
                          onChange={async (e) => {
                            const picked = Array.from(e.target.files ?? []);
                            try {
                              const ids = await Promise.all(picked.map((file) => attachFile(file, "EVIDENCE")));
                              setEvidenceFiles((current) => [...current, ...ids]);
                            } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload the file."); }
                            e.target.value = "";
                          }}
                        />
                        {evidenceFiles.length > 0 && <span className="mut"> {evidenceFiles.length} file(s) attached</span>}
                      </FormField>
                      <button type="submit" className="btn btn-bad btn-sm" disabled={isWorking}><Flag aria-hidden="true" />
                        Confirm dispute
                      </button>
                    </form>
                  )}
                </div>
              </section>
              {canEditBounty && checkCounts !== null && (
                <section className="card" aria-label="Next step">
                  <div className="card-b">
                    <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 600 }}>Next step</p>
                    <p className="mut" style={{ margin: 0, fontSize: 13 }}>{nextStepText}</p>
                  </div>
                </section>
              )}

              {isClient && (issue.status === "OPEN" || issue.status === "AWAITING_FUNDING") && applications.length > 0 && (
                <section className="card">
                  <div className="card-h">
                    <h2>Review Applicants</h2>
                    <span className="badge b-open" style={{ marginLeft: "auto" }}>
                      {applications.filter((a) => a.status === "PENDING").length} pending
                    </span>
                  </div>
                  <div className="card-b">
                    {issue.status === "OPEN" && checkCounts?.approved === 0 && (
                      <p className="mut" style={{ margin: "0 0 12px", fontSize: 12 }}>
                        No approved checks yet. Submissions will be reviewed manually.{" "}
                        <button type="button" className="text-[var(--link)] underline" onClick={() => openChecks(sourceReady ? "criteria" : "source")}>Set up checks</button>
                      </p>
                    )}
                    {issue.status === "OPEN" && (
                      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--ink-2)", marginBottom: 14 }}>
                        Delivery deadline
                        <input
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
                      <button type="button" className="btn btn-o btn-sm" style={{ marginBottom: 12 }} disabled={isWorking} onClick={() => void cancelFunding()}><X aria-hidden="true" />
                        Cancel reservation
                      </button>
                    )}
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
                                {app.developer.isGithubVerified && <ShieldCheck className="ico" aria-label="GitHub verified" style={{ color: "var(--ok)", width: 15, height: 15, flexShrink: 0 }} />}
                              </div>
                              <span className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                                {app.developer.reputationScore} rep
                                {!!app.developer.disputesLost && ` · ${app.developer.disputesLost} dispute${app.developer.disputesLost === 1 ? "" : "s"} lost`}
                              </span>
                            </div>
                            {app.status === "REJECTED" && <span className="badge b-closed" style={{ fontSize: 11 }}>Rejected</span>}
                            {app.status === "WITHDRAWN" && <span className="badge b-closed" style={{ fontSize: 11 }}>Withdrawn</span>}
                          </div>
                          <p style={{ margin: 0, padding: "8px 10px", fontSize: 13, lineHeight: 1.5, color: app.message ? "var(--ink-2)" : "var(--ink-3)", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, overflowWrap: "anywhere" }}>
                            {app.message || "No cover letter provided."}
                          </p>
                          {app.reuseOfIssueId && (
                            <p data-testid="reuse-price" style={{ margin: 0, fontSize: 12, color: "var(--ink-2)" }}>
                              Reuses their fix of <Link href={`/issues/${app.reuseOfIssueId}`}>a similar issue</Link>. Bounty{" "}
                              <b className="mono">{issue.bountyAmount} {issue.token.symbol}</b>, reuse price{" "}
                              <b className="mono">{reusePrice} {issue.token.symbol}</b>, you deposit{" "}
                              <b className="mono">{reuseDeposit} {issue.token.symbol}</b> with the fee.
                            </p>
                          )}
                          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {selectable && (
                              <button type="button" className="btn btn-p btn-sm" style={wide} disabled={isWorking} onClick={() => void assign(app.id)}><UserCheck aria-hidden="true" />Select developer</button>
                            )}
                            <div style={{ display: "grid", gridTemplateColumns: selectable ? "1fr 1fr" : "1fr", gap: 8 }}>
                              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => { void graphqlRequest<{ openApplicationChat: string }>(`mutation OpenChat($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: app.id }).then((r) => router.push(`/messages?c=${r.openApplicationChat}`)).catch((e) => setError(e.message)); }}><MessageSquare />Message</Button>
                              {selectable && (
                                <button type="button" className="btn btn-o btn-sm" style={{ ...wide, color: "var(--err, #ef4444)", borderColor: "var(--err, #ef4444)" }} disabled={isWorking} onClick={() => void reject(app.id)}><UserX aria-hidden="true" />Reject</button>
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
                <div className="panel-h">Members</div>
                <div className="panel-b members">
                  <div className="mem">
                    <span className="av av1">{(issue.client.name || "CL").slice(0, 2).toUpperCase()}</span>
                    <span style={{ fontSize: 13 }}>
                      <Link href={`/users/${issue.client.id}`} className="hover:underline"><b>{issue.client.name || "Client"}</b></Link>{" "}
                      <span style={{ color: "var(--ink-3)" }}>· client</span>
                    </span>
                  </div>

                  {issue.developer && (
                    <div className="mem">
                      <span className="av av2">{(issue.developer.name || issue.developer.walletAddress.slice(2, 4)).slice(0, 2).toUpperCase()}</span>
                      <span style={{ fontSize: 13 }}>
                        <Link href={`/users/${issue.developer.id}`} className="hover:underline"><b>{issue.developer.name || issue.developer.walletAddress.slice(0, 8)}</b></Link>{" "}
                        <span style={{ color: "var(--ink-3)" }}>· developer</span>
                      </span>
                    </div>
                  )}

                  <p style={{ fontSize: 11.5, color: "var(--ink-3)", margin: "4px 0 0 0" }}>
                    The arbiter enters this workroom only if a dispute is formally submitted.
                  </p>
                </div>
              </section>

              {/* What you are agreeing to */}
              <section className="panel note">
                <div className="panel-h">Escrow agreement</div>
                <div className="panel-b">
                  <ol className="steps">
                    <li><b>24 h</b> client funding reservation</li>
                    <li><b>7 days</b> review window after the latest submission</li>
                    <li><b>72 h</b> dispute evidence submission</li>
                    <li><b>Reuse</b> the developer keeps a non-exclusive licence to reuse their fix</li>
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
