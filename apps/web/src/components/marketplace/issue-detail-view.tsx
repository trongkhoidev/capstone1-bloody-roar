"use client";

import { useToastState } from "@/lib/toast";
import { confirmAction } from "@/lib/confirm";
import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import Link from "next/link";
import { DescriptionMarkdown } from "@/components/ui/description-markdown";
import { useRouter, useSearchParams } from "next/navigation";
import { issueStatus } from "@/lib/issue-status";
import { canWriteIssueChat, chatReadOnlyReason } from "@/lib/chat-access";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, ArrowLeft, ScanSearch, Eye, MessageSquare, Ellipsis, Users, Clock, RotateCw, Save, Pencil, GitBranch, CircleX, FileText, FileUp, Package, Lock, X, UserX, PackageCheck, Send, Star, ClipboardCheck, Undo2, Flag, Gavel, Handshake, Wallet, type LucideIcon } from "lucide-react";
import { GraphQLRequestError, graphqlRequest } from "@/lib/graphql-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { IssueChatRoom as ChatRoom } from "@/components/chat/chat-room";
import { ChatContextBar } from "@/components/chat/chat-context-bar";
import { ApplicantsPanel, type Application } from "@/components/issues/applicants-panel";
import { CreatePatchInstructions, DeliveriesPanel, isPatchFile, type Submission } from "@/components/issues/deliveries-panel";
import { BountyProgress } from "@/components/issues/bounty-progress";
import { ESCROW_ACTIONS, EscrowActionsPanel, visibleEscrowActions, type EscrowAction } from "@/components/issues/escrow-actions-panel";
import { errorMessage } from "@/lib/error-messages";
import { SourcePanel, type Source } from "@/components/issues/source-panel";
import { TestRunPanel } from "@/components/issues/test-run-panel";
import { AcceptanceReport } from "@/components/issues/acceptance-report";
import { TransactionStatus } from "@/components/escrow/transaction-status";
import { TestCasePanel } from "@/components/issues/test-case-panel";
import { EscrowDeadlines } from "@/components/issues/escrow-deadlines";
import { IssueComments } from "@/components/marketplace/issue-comments";
import { Button } from "@/components/ui/button";
import { ImageZoom } from "@/components/ui/image-zoom";
import { FormField } from "@/components/ui/form-field";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { useUiPreferences } from "@/lib/ui-preferences";
import { MarketplaceEmpty } from "./marketplace-empty";
import { ReleaseDialog } from "./release-dialog";
import type { IssueItem } from "./issue-card";
import { uploadFile } from "@/lib/upload";
import { bpsOf, depositTotal, formatTokenAmount, splitPayout } from "@bloody-roar/shared/money";
import { PLATFORM_FEE_BPS, REQUEST_CHANGES_NO_CHAIN_MARGIN_MS, REUSE_PRICE_BPS } from "@bloody-roar/shared/constants";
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
        id status onChain deliveryHash description pullRequestUrl submittedAt reviewedAt reviewNotes files { name size sha256 url } developer { name walletAddress }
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
      escrow { settlementClientBps chainTime availableActions { action enabledAt reasonDisabled } }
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
const DELETE_DELIVERY_FILE = `mutation DeleteDeliveryFile($id: ID!) { deleteDeliveryAttachment(attachmentId: $id) }`;
const EVIDENCE_CHAT = `query EvidenceChat($issue: String!, $after: String) {
  messages(issueId: $issue, first: 50, after: $after) {
    edges { node { id content senderId createdAt type } }
    pageInfo { hasNextPage startCursor }
  }
}`;
const CREATE_EVIDENCE = `mutation CreateEvidence($issue: ID!, $statement: String!, $files: [ID!], $chat: EvidenceChatRangeInput) { createEvidenceManifest(issueId: $issue, statement: $statement, attachmentIds: $files, chatRange: $chat) { id } }`;
const SUBMIT_COUNTERPARTY = `mutation PrepareCounterparty($issue: ID!, $manifest: ID!) { prepareSubmitCounterpartyEvidence(issueId: $issue, manifestId: $manifest) { intentId method contractAddress data value } }`;
const SUBMIT_REVIEW = `mutation SubmitReview($issue: ID!, $rating: Int!, $comment: String) { submitReview(issueId: $issue, rating: $rating, comment: $comment) { id } }`;
const PREPARE_RAISE_DISPUTE = `mutation PrepareRaise($issue: ID!, $manifest: ID!) { prepareRaiseDispute(issueId: $issue, manifestId: $manifest) { intentId method contractAddress data value } }`;
const CANCEL_MUTATION = `mutation Cancel($id: ID!) { cancelIssue(id: $id) { id status } }`;
const SUBMISSIONS_QUERY = `query TaskSubmissions($issueId: String!) { submissions(issueId: $issueId) { id status onChain deliveryHash description pullRequestUrl submittedAt reviewedAt reviewNotes files { name size sha256 url } developer { name walletAddress } } }`;

const recordView = (id: string) =>
  graphqlRequest("mutation RecordIssueView($id: ID!) { recordIssueView(issueId: $id) }", { id }).catch(() => undefined);

type PreparedStep = { intentId: string; method: string; contractAddress: string; data: string; value: string; expiresAt?: string };

const DETAIL_TABS = ["overview", "delivery", "chat", "escrow"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

type ReservationRow = { id: string; status: string; chainId: number; contractAddress: string; tokenAddress: string; escrowKey: string; termsHash: string; amountRaw: string; deliveryDeadline: string; clientWallet: string; developerWallet: string };

type ViewerCapabilities = { canApply?: boolean; canSelect: boolean; canFund: boolean; canSubmit: boolean; canRelease: boolean; canRequestChanges: boolean; canDispute: boolean; canProposeSettlement: boolean; canRevokeSettlement: boolean; canAcceptSettlement: boolean; canSubmitEvidence: boolean; canChallengeRuling: boolean; canFinalizeRuling: boolean; canFinalizeArbiterTimeoutSplit: boolean; canClaimMissedDeliveryRefund: boolean; canClaimReviewTimeout: boolean; similarFixIssueId?: string | null; canDeclineReuseOffer?: boolean; reuseOfferUntil?: string | null };
type IssueDetail = IssueItem & { commentCount: number; noExecutableTests: boolean; githubRepo?: string | null; bountyRaw: string; bountyDecimals: number; clientId: string; developerId?: string | null; developer?: IssueItem["client"] | null; viewerCapabilities?: ViewerCapabilities | null; escrow?: { amountRaw?: string; deliveryDeadline?: string; reviewDeadline?: string; deliveryHash?: string | null; chainOffsetMs?: number | null; chainTime?: string | null; settlementClientBps?: number | null; resolutionKind?: string; rulingClientBps?: number | null; clientAmountRaw?: string | null; developerAmountRaw?: string | null; availableActions?: Array<{ action: string; enabledAt?: string | null; reasonDisabled: string | null }> } | null };

type DetailResponse = { issue: (Omit<IssueDetail, "bountyAmount" | "bountyRaw" | "bountyDecimals"> & {
  bountyAmount: { formatted: string; raw: string; decimals: number };
  reservation?: (Pick<ReservationRow, "id" | "status"> & { amountRaw?: string; expiresAt?: string }) | null;
  ownerApplications?: Application[];
  viewerApplication?: { id: string; status: string; message?: string | null } | null;
  viewerSubmissions?: Submission[];
}) | null };

type ChatEvidence = { id: string; content: string; senderId: string; createdAt: string; type: string };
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
  const { t, rich, theme, locale } = useUiPreferences();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [applicationText, setApplicationText] = useState("");
  const [reuseFix, setReuseFix] = useState(false);
  const [reservedRaw, setReservedRaw] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [fundBy, setFundBy] = useState<string | null>(null);
  const [deliveryFiles, setDeliveryFiles] = useState<Array<{ id: string; name: string; size: number }>>([]);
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
  const [seenLatestId, setSeenLatestId] = useState<string | null>(null);
  const [deliveryChanged, setDeliveryChanged] = useState(false);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [deliveryDescription, setDeliveryDescription] = useState("");
  const [pullRequestUrl, setPullRequestUrl] = useState("");
  const [commitSha, setCommitSha] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [criteriaChecks, setCriteriaChecks] = useState<{ key: string; ids: Set<string> }>({ key: "", ids: new Set() });
  const checkKey = (sub: Submission) => `${sub.id}:${sub.deliveryHash}`;
  const checksOf = (sub: Submission) => criteriaChecks.key === checkKey(sub) ? criteriaChecks.ids : new Set<string>();
  const toggleCheck = (sub: Submission, id: string) => setCriteriaChecks((current) => {
    const ids = new Set(current.key === checkKey(sub) ? current.ids : []);
    if (!ids.delete(id)) ids.add(id);
    return { key: checkKey(sub), ids };
  });
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const checksParam = searchParams.get("checks");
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
  }, [issueId, tabParam]);
  const [discussionFocus, setDiscussionFocus] = useState<{ commentId?: string; notificationIds?: string[] } | null>(null);
  const [discussionCount, setDiscussionCount] = useState<number>();
  const bountyMenu = useRef<HTMLDetailsElement>(null);
  const checksSection = useRef<HTMLDivElement>(null);
  const editHeading = useRef<HTMLHeadingElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [actionsUnavailable, setActionsUnavailable] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useToastState("error");
  const [fundConfirm, setFundConfirm] = useState<{ applicationId?: string; raw: bigint } | null>(null);
  const [olderChat, setOlderChat] = useState<string | null>();
  const [chatOptions, setChatOptions] = useState<ChatEvidence[]>([]);
  const [chatRange, setChatRange] = useState<{ fromMessageId: string; toMessageId: string } | null>(null);
  const [counterFiles, setCounterFiles] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);
  useEffect(() => { setFundConfirm(null); }, [issueId]);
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
      if (isCurrent()) setError(errorMessage(reason, "Could not load this bounty. Refresh the page."));
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
    if (!found || !user?.id || !isCurrent() || actionRequest.current !== request) return;
    try {
      const { issue: actions } = await graphqlRequest<{ issue: Pick<IssueDetail, "viewerCapabilities" | "escrow"> | null }>(ACTIONS_QUERY, { id: issueId });
      if (!actions || !isCurrent() || actionRequest.current !== request) return;
      if (actions.escrow && !actions.escrow.chainTime) setActionsUnavailable(true);
      setIssue((current) => current?.id === issueId ? {
        ...current,
        viewerCapabilities: actions.viewerCapabilities ?? null,
        escrow: current.escrow ? { ...current.escrow, chainOffsetMs: actions.escrow?.chainTime ? Date.parse(actions.escrow.chainTime) - Date.now() : null, settlementClientBps: actions.escrow?.settlementClientBps ?? null, availableActions: actions.escrow?.availableActions ?? [] } : null,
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
    socket.on("connect", () => socket.emit("task:join", issueId));
    socket.on("test-run:progress", ({ runId }) => window.dispatchEvent(new CustomEvent("test-run:progress", { detail: runId })));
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
    if (checksParam !== "open" || activeTab !== "overview" || checkCounts === null) return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById("test-case-heading");
      if (!heading) return;
      heading.focus();
      const url = new URL(window.location.href);
      url.searchParams.delete("checks");
      window.history.replaceState(window.history.state, "", url);
    });
    return () => cancelAnimationFrame(frame);
  }, [checksParam, activeTab, checkCounts]);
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
    url.searchParams.delete("checks");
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
  const escrowActions = visibleEscrowActions(issue?.viewerCapabilities, issue?.escrow?.availableActions);
  const escrowCardVisible = Boolean(issue?.viewerCapabilities?.canSubmitEvidence || escrowActions.length);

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
      setUploadStatus(t("{file} uploaded.", { file: file.name }));
      return attachmentId;
    } catch (reason) {
      setUploadStatus(null);
      throw reason;
    }
  };

  const removeDeliveryFile = async (id: string) => {
    await graphqlRequest(DELETE_DELIVERY_FILE, { id });
    setDeliveryFiles((current) => current.filter((item) => item.id !== id));
  };

  const saveDraft = async () => {
    const draft = await graphqlRequest<{ createSubmissionDraft: { id: string } }>(CREATE_DRAFT, { issue: issueId, submission: draftId, description: deliveryDescription.trim(), pullRequestUrl: pullRequestUrl.trim() || null, commitSha: commitSha.trim() || null, files: deliveryFiles.map((file) => file.id) });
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
    } catch (reason) { setError(errorMessage(reason, "Could not prepare the submission. Please try again.")); }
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
    } catch (reason) { setPreparedSubmit(null); setError(errorMessage(reason, "Could not submit work. Please try again.")); }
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
      } else setError(errorMessage(reason, "Could not review delivery. Please try again."));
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
  const runEscrowAction = async (action: EscrowAction, bps?: number) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      if (action.action === "acceptSettlement") {
        const latest = (await graphqlRequest<{ issue: Pick<IssueDetail, "escrow"> | null }>(ACTIONS_QUERY, { id: issueId })).issue?.escrow?.settlementClientBps ?? null;
        if (latest !== bps) {
          setIssue((current) => current?.escrow ? { ...current, escrow: { ...current.escrow, settlementClientBps: latest } } : current);
          setError("The proposal changed since you opened this page. Check the new split and accept again.");
          return;
        }
      }
      const variables: Record<string, unknown> = action.needsPercent
        ? { issue: issueId, bps }
        : { issue: issueId };
      const prepared = await graphqlRequest<Record<string, PreparedStep>>(action.mutation, variables);
      await sendTracked([prepared[action.field]!]);
      setNotice(t("{action}: sent on-chain.", { action: t(action.label) }));
      awaitChain();
    } catch (reason) { setError(errorMessage(reason, t("Could not finish “{action}”. Please try again.", { action: t(action.label) }))); }
    finally { setIsWorking(false); }
  };

  const submitCounterpartyEvidence = async (statement: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      const evidence = await graphqlRequest<{ createEvidenceManifest: { id: string } }>(CREATE_EVIDENCE, { issue: issueId, statement, files: counterFiles, chat: chatRange });
      const prepared = await graphqlRequest<{ prepareSubmitCounterpartyEvidence: PreparedStep }>(SUBMIT_COUNTERPARTY, { issue: issueId, manifest: evidence.createEvidenceManifest.id });
      await sendTracked([prepared.prepareSubmitCounterpartyEvidence]);
      setNotice("Counterparty evidence sent on-chain."); setCounterFiles([]); setChatRange(null); awaitChain();
      return true;
    } catch (reason) { setError(errorMessage(reason, "Could not submit evidence. Please try again.")); return false; }
    finally { setIsWorking(false); }
  };

  const submitReview = async (event: React.FormEvent) => {
    event.preventDefault(); setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(SUBMIT_REVIEW, { issue: issueId, rating: reviewRating, comment: reviewComment.trim() || null });
      setNotice("Thanks for the review."); setReviewComment(""); await load();
    } catch (reason) { setError(errorMessage(reason, "Could not save the review. Please try again.")); }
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
    } catch (reason) { setError(errorMessage(reason, "Could not apply. Please try again.")); }
    finally { setIsWorking(false); }
  };

  const declineReuseOffer = async () => {
    if (!await confirmAction({ title: t("Decline this offer?"), description: t("The bounty opens to everyone and you no longer have priority on it."), confirmLabel: t("Decline and open to everyone"), tone: "danger" })) return;
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(DECLINE_REUSE_OFFER, { issueId });
      setNotice("Offer declined. The bounty is now open to everyone.");
      await load("applications");
    } catch (reason) { setError(errorMessage(reason, "Could not decline the offer. Please try again.")); }
    finally { setIsWorking(false); }
  };

  const withdraw = async (applicationId: string) => {
    if (!await confirmAction({ title: t("Withdraw your application?"), description: t("The client can no longer choose you. You can apply again while the bounty is open."), confirmLabel: t("Withdraw application"), tone: "danger" })) return;
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(WITHDRAW_APPLICATION, { id: applicationId });
      setNotice("Application withdrawn.");
      await load("applications");
    } catch (reason) { setError(errorMessage(reason, "Could not withdraw the application. Please try again.")); }
    finally { setIsWorking(false); }
  };

  const reject = async (applicationId: string) => {
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(REJECT_APPLICATION, { id: applicationId });
      setNotice("Applicant rejected.");
      await load("applications");
    } catch (reason) { setError(errorMessage(reason, "Could not reject the applicant. Please try again.")); }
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
    } catch (reason) { setError(errorMessage(reason, "Could not update the bounty. Please try again.")); }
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
    } catch (reason) { setError(errorMessage(reason, "Could not select developer. Please try again.")); }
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
    } catch (reason) { setError(errorMessage(reason, "Could not fund the escrow. Please try again.")); }
    finally { setIsWorking(false); }
  };

  // Client drops a reservation that is still waiting for funding.
  const cancelFunding = async () => {
    if (!reservationId) return;
    if (!await confirmAction({ title: t("Cancel this reservation?"), description: t("Cancelling reopens the bounty. No money has moved yet."), confirmLabel: t("Cancel reservation"), tone: "danger" })) return;
    setIsWorking(true); setError(null); setNotice(null);
    try {
      await graphqlRequest(CANCEL_RESERVATION, { id: reservationId });
      setReservationId(null);
      setReservedRaw(null);
      setFundBy(null);
      setNotice("Reservation cancelled.");
      void load();
    } catch (reason) { setError(errorMessage(reason, "Could not cancel the reservation. Please try again.")); }
    finally { setIsWorking(false); }
  };

  const openApplicationChat = (applicationId: string) => {
    void graphqlRequest<{ openApplicationChat: string }>(`mutation OpenChat($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: applicationId })
      .then((result) => router.push(`/messages?c=${result.openApplicationChat}`))
      .catch((reason) => setError(errorMessage(reason, "Could not open the conversation. Please try again.")));
  };

  const cancel = async () => {
    if (!await confirmAction({ title: t("Cancel this open bounty?"), description: t("This cannot be undone. Funded bounties cannot be cancelled here; funds must be handled through escrow."), confirmLabel: t("Cancel bounty"), cancelLabel: t("Keep bounty"), tone: "danger" })) return;
    setIsWorking(true); setError(null);
    try { await graphqlRequest(CANCEL_MUTATION, { id: issueId }); await load(); }
    catch (reason) { setError(errorMessage(reason, "Could not cancel bounty. Please try again.")); }
    finally { setIsWorking(false); }
  };

  const raiseDispute = async () => {
    setDisputeConfirm(false); setIsWorking(true); setError(null); setNotice(null);
    try {
      const evidence = await graphqlRequest<{ createEvidenceManifest: { id: string } }>(CREATE_EVIDENCE, { issue: issueId, statement: disputeReason.trim(), files: evidenceFiles, chat: chatRange });
      const prepared = await graphqlRequest<{ prepareRaiseDispute: PreparedStep }>(PREPARE_RAISE_DISPUTE, { issue: issueId, manifest: evidence.createEvidenceManifest.id });
      await sendTracked([prepared.prepareRaiseDispute]);
      setNotice("Dispute opened on-chain. The arbiter will review the evidence.");
      setShowDisputeForm(false); setDisputeReason(""); setEvidenceFiles([]); setUploadStatus(null); awaitChain();
    } catch (reason) { setError(errorMessage(reason, "Could not open dispute. Please try again.")); }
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
  const selectBlocker = issue.status !== "OPEN" || checkCounts === null ? null
    : !checkCounts.approved ? "No approved checks yet."
    : testSource && testSource.status !== "FAILED" && !(sourceReady && !testSource.framework) && !requiresTests ? "No approved test with code yet." : null;
  const nextStepText = checkCounts?.approved ? (selectBlocker ? "Approve a test with code, then select a developer." : "Wait for applicants, then select a developer.")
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
  const proposedBps = issue.escrow?.settlementClientBps;
  const ruledBps = issue.escrow?.rulingClientBps;
  const ruledSplit = ruledBps == null ? "" : ` ${splitText(ruledBps)}`;
  const outcomes: Record<string, string> = {
    revokeSettlement: t("Withdraws your proposal. No money moves."),
    acceptSettlement: proposedBps == null ? "" : t("This closes the bounty and cannot be undone."),
    challengeRuling: t("Asks the arbiter for a final ruling. No money moves yet."),
    finalizeRuling: `${t("Pays both sides as the arbiter ruled and closes the bounty.")}${ruledSplit}`,
    finalizeArbiterTimeoutSplit: splitText(5000),
    claimMissedDeliveryRefund: t("Returns {total} to the client, fee included, and closes the bounty.", { total: splitAt(10_000).client }),
    claimReviewTimeout: t("Pays the developer {amount} and closes the bounty.", { amount: money(payout.developer) }),
    proposeSettlement: t("Money moves only if the other side accepts."),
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
      if (selectBlocker) return { text: t(nextStepText), label: t("Set up checks"), icon: ClipboardCheck, run: () => openChecks(sourceReady ? "criteria" : "source") };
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
                <MessageSquare className="h-4 w-4" aria-hidden="true" />{rich("Discussion ({commentCount})", { commentCount: discussionCount ?? issue.commentCount ?? 0 })}{unreadDiscussionIds.length > 0 && <span className="badge b-info">{rich("{count} new", { count: unreadDiscussionIds.length })}</span>}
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
                      void cancel();
                    }}><CircleX aria-hidden="true" />{t("Cancel bounty")}</button>
                  </div>
                </details>
              )}
            </div>
          </header>

          <section className="card" aria-label={t("Next step")}>
            <div className="card-b" style={{ gap: 14 }}>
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

          {!["COMPLETED", "CANCELLED"].includes(issue.status) && issue.noExecutableTests === true && isClient && <span className="badge b-attn self-start">{t("No automated checks")}</span>}
          {!["COMPLETED", "CANCELLED"].includes(issue.status) && issue.noExecutableTests === true && !isClient && (
            <aside role="alert" aria-label={t("Automated checks warning")} style={{ display: "flex", gap: 12, padding: 18, borderRadius: 10, border: "1px solid var(--gold-line)", background: "var(--warn-bg)", color: "var(--warn)" }}>
              <AlertTriangle aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0 }} />
              <div>
                <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{t("This bounty has no automated checks.")}</p>
                <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.5 }}>{t("No automated patch checks or secret screening are enforced for this bounty.")}</p>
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
            ><FileText aria-hidden="true" />{t("Overview & Scope")}</button>
            <button
              type="button"
              role="tab"
              id="workroom-delivery-tab"
              aria-selected={activeTab === "delivery"}
              className={activeTab === "delivery" ? "on" : ""}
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
                  <span className="tab-badge" aria-label={t("{chatUnread} unread messages", { chatUnread })}>{chatUnread > 99 ? "99+" : chatUnread}</span>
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
                          <div className="two">
                            <FormField label={t("Pull request URL")}>
                              <input
                                type="url"
                                className="inp"
                                value={pullRequestUrl}
                                onChange={(e) => setPullRequestUrl(e.target.value)}
                                placeholder={t("https://github.com/org/repo/pull/123")}
                              />
                            </FormField>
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
                          <div className="field">
                            <div className="flex flex-wrap items-center gap-2">
                              <label htmlFor="delivery-files" className="flab">{requiresTests ? t("Patch file (required)") : t("Attach files (optional)")}</label>
                              <CreatePatchInstructions />
                            </div>
                            <input
                              type="file"
                              multiple
                              id="delivery-files"
                              aria-describedby="delivery-files-hint"
                              className="peer sr-only"
                              disabled={isWorking}
                              onChange={async (e) => {
                                const chosen = Array.from(e.target.files ?? []);
                                const lastPatch = chosen.filter((file) => isPatchFile(file.name)).at(-1);
                                const picked = chosen.filter((file) => (!isPatchFile(file.name) || file === lastPatch) && !deliveryFiles.some((f) => f.name === file.name && f.size === file.size));
                                try {
                                  const added = await Promise.all(picked.map(async (file) => ({ id: await attachFile(file, "DELIVERY"), name: file.name, size: file.size })));
                                  const replacesPatch = added.some((file) => isPatchFile(file.name));
                                  if (replacesPatch) deliveryFiles.filter((file) => isPatchFile(file.name)).forEach((file) => void graphqlRequest(DELETE_DELIVERY_FILE, { id: file.id }).catch(() => undefined));
                                  setDeliveryFiles((current) => [...current.filter((file) => !(replacesPatch && isPatchFile(file.name))), ...added]);
                                  if (picked.length < chosen.length) setUploadStatus("Skipped files that are already attached or extra patches. Only one .patch or .diff file is kept.");
                                } catch (reason) { setError(errorMessage(reason, "Could not upload the file. Please try again.")); }
                                e.target.value = "";
                              }}
                            />
                            <label htmlFor="delivery-files" className="btn btn-o self-start peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--link)] peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                              <FileUp size={18} aria-hidden="true" />{t("Upload files")}</label>
                            <span id="delivery-files-hint" className="hint">
                              {requiresTests
                                ? t("Attach one .patch or .diff file (up to 50 MB) against the original source. Tests run on this file. Other files can be up to 100 MB each.")
                                : t("You can attach a .patch or .diff file up to 50 MB for the client to apply. Other files can be up to 100 MB each.")}
                            </span>
                          </div>
                          {deliveryFiles.length > 0 && (
                            <ul aria-label={t("Attached files")} style={{ display: "grid", gap: 6, margin: 0, padding: 0, listStyle: "none" }}>
                              {deliveryFiles.map((file) => (
                                <li key={file.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                  <FileText size={16} aria-hidden="true" />
                                  <span>{file.name}</span>
                                  {isPatchFile(file.name) && <span className="mut">{t("· used to run tests")}</span>}
                                  <Button type="button" variant="outline" size="sm" disabled={isWorking} aria-label={t("Remove {name}", { name: file.name })} onClick={() => void removeDeliveryFile(file.id).catch((reason) => setError(errorMessage(reason, "Could not remove the file. Please try again.")))}><X />{t("Remove")}</Button>
                                </li>
                              ))}
                            </ul>
                          )}
                          {uploadStatus && <p className="mut" style={{ fontSize: 12 }}>{uploadStatus}</p>}
                          {requiresTests && <>
                            <Button type="button" variant="outline" style={{ alignSelf: "flex-start" }} disabled={isWorking || !hasDelivery} onClick={() => { setIsWorking(true); void saveDraft().catch((e) => setError(errorMessage(e, "Could not save the draft. Please try again."))).finally(() => setIsWorking(false)); }}><Save />{t("Save draft to run tests")}</Button>
                            {draftId && <TestRunPanel key={`${draftId}:${draftSaves}`} issueId={issueId} submissionId={draftId} canRun onPassed={setTestsPassed} />}
                            {draftId && <AcceptanceReport key={`report:${draftId}:${draftSaves}`} submissionId={draftId} followDraft />}
                            {!testsPassed && <p className="text-sm">{t("Pass at least half of the approved tests on this draft before you prepare the submission.")}</p>}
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
                              title={actionOf("submitWork")?.reasonDisabled ?? undefined}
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
                  <DeliveriesPanel
                    issueId={issueId}
                    submissions={submissions}
                    requiresTests={requiresTests}
                    newVersion={newVersion}
                    onOpenNewVersion={openNewVersion}
                    review={isClient && issue.status === "IN_PROGRESS" && ((issue.viewerCapabilities?.canRelease && actionOf("releaseFunds")) || issue.viewerCapabilities?.canRequestChanges) ? {
                      isWorking,
                      reviewDeadline: issue.escrow?.deliveryHash ? issue.escrow.reviewDeadline ?? null : null,
                      reviewClosesAt: issue.escrow?.reviewDeadline ? Date.parse(issue.escrow.reviewDeadline) - (issue.escrow.chainOffsetMs ?? REQUEST_CHANGES_NO_CHAIN_MARGIN_MS) : null,
                      reviewClosedReason: issue.escrow?.reviewDeadline && issue.escrow.chainOffsetMs == null ? t("We could not confirm the chain time, so Request changes closes one hour before the review deadline. Try again in a moment.") : null,
                      requestChangesClosed: issue.viewerCapabilities?.canRequestChanges === false,
                      releaseReason: actionOf("releaseFunds")?.reasonDisabled ?? (issue.viewerCapabilities?.canRelease ? null : "Release is unavailable until the escrow can be checked. Try again in a moment."),
                      notes: reviewNotes,
                      onNotesChange: setReviewNotes,
                      onRequestChanges: (sub) => void reviewDelivery(sub.id, false),
                      onRelease: setReleaseTarget,
                      checked: checksOf,
                      onToggleCheck: toggleCheck,
                    } : null}
                  />
                  {releaseTarget?.deliveryHash && (
                    <ReleaseDialog
                      key={`${issueId}:${releaseTarget.id}:${releaseTarget.deliveryHash}`}
                      issueId={issueId}
                      deliveryHash={releaseTarget.deliveryHash}
                      developerShare={devShare}
                      platformFee={platformFee}
                      clientTotal={clientTotal}
                      feePercent={feePercent}
                      tokenSymbol={issue.token.symbol}
                      newVersion={newVersion}
                      checked={checksOf(releaseTarget)}
                      onToggle={(id) => toggleCheck(releaseTarget, id)}
                      onCancel={() => setReleaseTarget(null)}
                      onConfirm={confirmRelease}
                    />
                  )}
                </>
              )}

              {/* TAB 3: CHAT */}
              {escrowCardVisible && (
                <EscrowActionsPanel
                  actions={escrowActions.filter((action) => action.action !== step.action)}
                  outcomes={outcomes}
                  evidenceInput={evidenceInput(counterFiles, setCounterFiles)}
                  available={issue.escrow?.availableActions}
                  canSubmitEvidence={Boolean(issue.viewerCapabilities?.canSubmitEvidence)}
                  isWorking={isWorking}
                  settlement={{ principalRaw, decimals: issue.bountyDecimals, symbol: issue.token.symbol, clientBps: issue.escrow?.settlementClientBps ?? null }}
                  onRun={(action, bps) => void runEscrowAction(action, bps)}
                  onSubmitEvidence={submitCounterpartyEvidence}
                />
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
                      readOnlyReason={chatReadOnlyReason({ kind: "ISSUE_WORK", issueStatus: issue.status, isAdmin })}
                      header={<ChatContextBar
                        status={issue.status}
                        viewer={isClient ? "client" : isDeveloper ? "developer" : "other"}
                        delivered={Boolean(issue.escrow?.deliveryHash)}
                        deliveryDeadline={issue.escrow?.deliveryDeadline ?? null}
                        reviewDeadline={issue.escrow?.reviewDeadline ?? null}
                        payout={`${devShare} ${issue.token.symbol}`}
                        refund={`${clientTotal} ${issue.token.symbol}`}
                      />}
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
                        <dt>{rich("Platform Fee ({feePercent})", { feePercent })}</dt>
                        <dd className="mono">{platformFee} {issue.token.symbol}</dd>
                        <dt>{t("Review Timeout")}</dt>
                        <dd className="mono">{t("7 days after the latest submission")}</dd>
                        <dt>{t("Dispute Window")}</dt>
                        <dd className="mono">{t("72 hours evidence window")}</dd>
                      </dl>
                    </div>

                    <div className="banner bn-info" style={{ marginTop: 8 }}>
                      <div>{rich("**On-chain guarantee:** Funds are held in the BloodyRoarEscrow smart contract. Neither the client nor the platform can withdraw unilaterally once funded.")}</div>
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
                  <p className="mt-1 text-xs text-[var(--ink-3)]">{rich("{feePercent} fee · client pays", { feePercent })}</p>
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
                    <AuthRequiredPanel
                      compact
                      title={t("Ready to apply?")}
                      description={t("Connect your wallet to submit an application.")}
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
                              onClick={() => void withdraw(myApplication.id)}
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
                              <input type="checkbox" checked={reuseFix} onChange={(e) => setReuseFix(e.target.checked)} />{rich("Reuse my fix of issue BR-{similarFixIssueId} for {reusePrice} {symbol} ({REUSE_PRICE_BPS}% of the bounty)", { similarFixIssueId: issue.viewerCapabilities.similarFixIssueId.slice(0, 8), reusePrice, symbol: issue.token.symbol, REUSE_PRICE_BPS: REUSE_PRICE_BPS / 100 })}</label>
                          )}
                          {issue.viewerCapabilities?.reuseOfferUntil && (
                            <p style={{ fontSize: 13, color: "var(--ink-2)", margin: 0 }} data-testid="reuse-offer-note">
                              {issue.viewerCapabilities.canApply
                                ? t("You fixed a matching issue, so you can apply first until {time}.", { time: new Date(issue.viewerCapabilities.reuseOfferUntil).toLocaleString(locale) })
                                : t("Reserved for the developer who fixed a matching issue until {time}.", { time: new Date(issue.viewerCapabilities.reuseOfferUntil).toLocaleString(locale) })}
                            </p>
                          )}
                          <button type="submit" className="btn btn-p" disabled={isWorking || issue.viewerCapabilities?.canApply !== true}>
                            <Send aria-hidden="true" />{" "}{t("Apply to this task")}</button>
                          {issue.viewerCapabilities?.canDeclineReuseOffer && (
                            <button type="button" className="btn btn-o btn-sm" disabled={isWorking} onClick={declineReuseOffer}><UserX aria-hidden="true" />{t("Decline and open to everyone")}</button>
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
                <ApplicantsPanel
                  notice={selectBlocker ? (
                    <p className="mut" style={{ margin: "0 0 12px", fontSize: 12 }}>
                        {rich("{selectBlocker} Approve one before selecting a developer.", { selectBlocker: t(selectBlocker) })}{" "}
                        <button type="button" className="text-[var(--link)] underline" onClick={() => openChecks(sourceReady ? "criteria" : "source")}>{t("Set up checks")}</button>
                      </p>
                  ) : null}
                  applications={applications}
                  issueOpen={issue.status === "OPEN"}
                  canSelect={Boolean(issue.viewerCapabilities?.canSelect)}
                  selectBlocked={Boolean(selectBlocker)}
                  isWorking={isWorking}
                  deliveryDeadline={deliveryDeadline}
                  onDeadlineChange={setDeliveryDeadline}
                  onCancelReservation={canFundEscrow ? () => void cancelFunding() : null}
                  onMessage={openApplicationChat}
                  onSelect={(id) => { const reuse = applications.find((application) => application.id === id)?.reuseOfIssueId; setFundConfirm({ applicationId: id, raw: reuse ? reuseRaw : BigInt(issue.bountyRaw) }); }}
                  onReject={async (id) => {
                    const { developer } = applications.find((application) => application.id === id)!;
                    if (await confirmAction({ title: t("Reject {name}?", { name: developer.name || developer.walletAddress.slice(0, 10) }), description: t("They are told they were not selected and cannot apply to this bounty again."), confirmLabel: t("Reject"), tone: "danger" })) await reject(id);
                  }}
                  bounty={issue.bountyAmount}
                  reusePrice={reusePrice}
                  reuseDeposit={reuseDeposit}
                  symbol={issue.token.symbol}
                />
              )}

              {/* Members Panel */}
              <section className="panel">
                <div className="panel-h">{t("Members")}</div>
                <div className="panel-b members">
                  <div className="mem">
                    <span className="av av1">{(issue.client.name || "CL").slice(0, 2).toUpperCase()}</span>
                    <span style={{ fontSize: 13 }}>
                      <Link href={`/users/${issue.client.id}`} className="hover:underline"><b>{issue.client.name || t("Client")}</b></Link>{" "}
                      <span style={{ color: "var(--ink-3)" }}>{t("· client")}</span>
                    </span>
                  </div>

                  {issue.developer && (
                    <div className="mem">
                      <span className="av av2">{(issue.developer.name || issue.developer.walletAddress.slice(2, 4)).slice(0, 2).toUpperCase()}</span>
                      <span style={{ fontSize: 13 }}>
                        <Link href={`/users/${issue.developer.id}`} className="hover:underline"><b>{issue.developer.name || issue.developer.walletAddress.slice(0, 8)}</b></Link>{" "}
                        <span style={{ color: "var(--ink-3)" }}>{t("· developer")}</span>
                      </span>
                    </div>
                  )}

                  <p style={{ fontSize: 11.5, color: "var(--ink-3)", margin: "4px 0 0 0" }}>{t("The arbiter enters this workroom only if a dispute is formally submitted.")}</p>
                </div>
              </section>

              {/* What you are agreeing to */}
              <section className="panel note">
                <div className="panel-h">{t("Escrow agreement")}</div>
                <div className="panel-b">
                  <ol className="steps">
                    <li>{rich("**24 h** client funding reservation")}</li>
                    <li>{rich("**7 days** review window after the latest submission")}</li>
                    <li>{rich("**72 h** dispute evidence submission")}</li>
                    <li>{rich("**Reuse** the developer keeps a non-exclusive licence to reuse their fix")}</li>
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
