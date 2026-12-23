"use client";

import { useToastState } from "@/lib/toast";
import { confirmAction } from "@/lib/confirm";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { uploadFile, uploadType } from "@/lib/upload";
import { io, type Socket } from "socket.io-client";
import { Check, CircleHelp, Copy, FileText, KeyRound, MoreHorizontal, Paperclip, Pencil, Pin, PinOff, Reply, Send, ShieldCheck, Undo2, X, ChevronUp } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { CHAT_FILE_TYPES, CHAT_MAX_FILE_SIZE_BYTES } from "@bloody-roar/shared/constants";
import { formatFileSize } from "@bloody-roar/shared/utils";
import { GraphQLRequestError, graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { Button } from "@/components/ui/button";
import type { ChatMessagePayload } from "@bloody-roar/shared/types";
import { VoiceCall } from "./voice-call";
import { chatPrompts } from "@bloody-roar/shared/chat-prompts";
import { issueStatus } from "@/lib/issue-status";
import { useUiPreferences } from "@/lib/ui-preferences";

const CONTEXT_QUERY = `query ChatContext($id: ID!, $page: ID!, $issueId: String!) { conversation(id: $id) { canWrite issue { clientId status deliveryDeadline escrow { deliveryDeadline } reservation { deliveryDeadline } latestSubmission { status changesRequested } } } issue(id: $page) { id } testCases(issueId: $issueId) { title isApproved } }`;
type ContextIssue = { clientId: string; status: string; deliveryDeadline: string | null; escrow: { deliveryDeadline: string } | null; reservation: { deliveryDeadline: string } | null; latestSubmission: { status: string; changesRequested: boolean } | null };
type ChatContext = { clientId: string; status: string; deliveryDeadline: string | null; delivered: boolean; criteria: string[]; canWrite: boolean; canOpenIssue: boolean };

const CHAT_QUERY = `
  query TaskMessages($conversationId: ID!, $after: String) {
    messages(conversationId: $conversationId, first: 50, after: $after) {
      edges { cursor node {
        id content recalledContent type wasModified conversationId issueId senderId replyToId createdAt pinnedById isDeleted editedAt
        replyTo { senderId senderName content type isDeleted }
        sender { name avatar }
        attachments { id fileName fileUrl fileSize fileMime }
      } }
      pageInfo { hasNextPage startCursor }
    }
  }
`;
const CAN_PIN_QUERY = `query CanPinMessages($conversationId: ID!) { canPinMessages(conversationId: $conversationId) }`;
const PINNED_QUERY = `
  query PinnedMessages($conversationId: ID!) {
    pinnedMessages(conversationId: $conversationId) {
      id content type wasModified conversationId issueId senderId replyToId createdAt pinnedById isDeleted editedAt
      sender { name avatar }
      attachments { id fileName fileUrl fileSize fileMime }
    }
  }
`;

type Quote = { senderId: string; senderName: string | null; content: string; type: string; isDeleted: boolean };
type HistoryMessage = {
  replyTo?: Quote | null;
  conversationId?: string | null;
  id: string;
  content: string;
  recalledContent?: string | null;
  type: "TEXT" | "FILE" | "SYSTEM" | "SECRET";
  wasModified: boolean;
  issueId: string;
  senderId: string;
  replyToId?: string | null;
  pinnedById?: string | null;
  isDeleted?: boolean;
  editedAt?: string | null;
  createdAt: string;
  sender: { name?: string | null; avatar?: string | null };
  attachments: Array<{ id: string; fileName: string; fileUrl: string; fileSize: number; fileMime: string }>;
};

type HistoryResponse = {
  messages: {
    edges: Array<{ cursor: string; node: HistoryMessage }>;
    pageInfo: { hasNextPage: boolean; startCursor?: string | null };
  };
};

type DisplayMessage = ChatMessagePayload & { replyQuote?: Quote; recalledContent?: string };
type ConnectionState = "connecting" | "joining" | "ready" | "offline";

function mergeMessages(...groups: DisplayMessage[][]): DisplayMessage[] {
  const byId = new Map<string, DisplayMessage>();
  for (const message of groups.flat()) {
    const quote = byId.get(message.id)?.replyQuote;
    byId.set(message.id, quote && !message.replyQuote ? { ...message, replyQuote: quote } : message);
  }
  return [...byId.values()].sort((left, right) => {
    const difference = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return difference || left.id.localeCompare(right.id);
  });
}

function withPin(message: DisplayMessage, pinnedById: string | null | undefined): DisplayMessage {
  const next = { ...message };
  delete next.pinnedById;
  return pinnedById ? { ...next, pinnedById } : next;
}

function toDisplayMessage(node: HistoryMessage): DisplayMessage {
  const attachment = node.attachments[0];
  return {
    id: node.id,
    content: node.content,
    type: node.type,
    senderId: node.senderId,
    senderName: node.sender.name ?? "Member",
    ...(node.sender.avatar ? { senderAvatar: node.sender.avatar } : {}),
    issueId: node.issueId,
    conversationId: node.conversationId ?? "",
    wasModified: node.wasModified,
    ...(node.replyToId ? { replyToId: node.replyToId } : {}),
    ...(node.replyTo ? { replyQuote: node.replyTo } : {}),
    ...(node.pinnedById ? { pinnedById: node.pinnedById } : {}),
    ...(node.isDeleted ? { isDeleted: true } : {}),
    ...(node.recalledContent ? { recalledContent: node.recalledContent } : {}),
    ...(node.editedAt ? { editedAt: node.editedAt } : {}),
    ...(attachment ? {
      attachmentId: attachment.id,
      fileUrl: attachment.fileUrl,
      fileName: attachment.fileName,
      fileSize: attachment.fileSize,
      fileMime: attachment.fileMime,
    } : {}),
    createdAt: node.createdAt,
  };
}


const REPORT_REASONS = ["MALWARE", "NSFW", "SPAM", "OTHER"] as const;

function FileReport({ attachmentId }: { attachmentId: string }) {
  const { t } = useUiPreferences();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]>("SPAM");
  const [state, setState] = useState<"idle" | "sending" | "reported" | "duplicate">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "reported" || state === "duplicate") return <p className="mt-1 px-1 text-[10px] text-[color:var(--ink-3)]">{state === "reported" ? t("Reported") : t("Already reported")}</p>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-1 px-1 text-[10px] text-[color:var(--ink-3)] underline-offset-2 hover:underline">{t("Report")}</button>;
  const submit = async () => {
    setState("sending"); setError(null);
    try {
      await graphqlRequest(`mutation ReportAttachment($attachmentId: ID!, $reason: ReportReason!) { reportAttachment(attachmentId: $attachmentId, reason: $reason) }`, { attachmentId, reason });
      setState("reported");
    } catch (cause) {
      if (cause instanceof GraphQLRequestError && cause.code === "CONFLICT") { setState("duplicate"); return; }
      setState("idle");
      setError(cause instanceof Error ? cause.message : "Could not report this file.");
    }
  };
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[10px] text-[color:var(--ink-3)]">
      <select aria-label={t("Report reason")} value={reason} onChange={(event) => setReason(event.target.value as typeof reason)} className="rounded border border-[color:var(--line)] bg-[color:var(--surface)] px-1.5 py-1 text-[11px] text-[color:var(--ink)]">
        {REPORT_REASONS.map((value) => <option key={value} value={value}>{value === "NSFW" ? t("NSFW") : value.charAt(0) + value.slice(1).toLowerCase()}</option>)}
      </select>
      <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={state === "sending"} onClick={() => void submit()} aria-label={t("Confirm report")}>{t("Report file")}</Button>
      <button type="button" onClick={() => { setOpen(false); setError(null); }} className="hover:underline">{t("Cancel")}</button>
      {error && <span role="alert" className="text-[color:var(--bad)]">{t(error)}</span>}
    </div>
  );
}

function SecretReveal({ messageId }: { messageId: string }) {
  const { t } = useUiPreferences();
  const [value, setValue] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reveal = async () => {
    setError(null);
    try {
      setValue((await graphqlRequest<{ revealSecretMessage: string }>(`mutation RevealSecret($id: ID!) { revealSecretMessage(id: $id) }`, { id: messageId })).revealSecretMessage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reveal this secret.");
    }
  };
  return (
    <div className="text-sm leading-6">
      <p className="flex items-center gap-1.5 font-medium"><KeyRound className="h-3.5 w-3.5" />{t("Secret")}</p>
      {value === null
        ? <button type="button" onClick={() => void reveal()} className="text-xs underline underline-offset-2">{t("Reveal")}</button>
        : <>
          <p className="mt-1 whitespace-pre-wrap break-all font-mono text-xs">{value}</p>
          <div className="mt-1 flex gap-3 text-xs">
            <button type="button" onClick={() => { setError(null); void navigator.clipboard.writeText(value).then(() => setCopied(true), () => setError("Copy failed, select the text instead.")); }} className="underline underline-offset-2">{copied ? t("Copied") : t("Copy")}</button>
            <button type="button" onClick={() => { setValue(null); setCopied(false); }} className="underline underline-offset-2">{t("Hide")}</button>
          </div>
        </>}
      {error && <p role="alert" className="text-xs">{t(error)}</p>}
    </div>
  );
}

const GROUP_MS = 2 * 60_000;
const MENU_WIDTH = 128;
const INLINE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const CHAT_FILE_ERRORS: Record<string, string> = {
  FILE_TYPE_NOT_ALLOWED: "This file type can't be sent in chat.",
  FILE_TOO_LARGE: "Chat files must be 10 MB or smaller.",
  FILE_CONTENT_MISMATCH: "The file content doesn't match its type.",
  FILE_CONTAINS_SECRET: "This file looks like it contains a secret, so it can't be sent in chat.",
};

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

function formatMessageTime(value: string, locale?: string) {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export function ChatRoom({
  issueId,
  conversationId,
  issueTitle,
  readOnly = false,
  readOnlyReason,
  kind,
  header,
  onConversationChanged,
}: {
  issueId: string;
  conversationId: string;
  issueTitle?: string;
  readOnly?: boolean;
  readOnlyReason?: string;
  kind?: "ISSUE_WORK" | "APPLICATION";
  header?: React.ReactNode;
  onConversationChanged?: () => void;
}) {
  const { t, rich, locale } = useUiPreferences();
  const user = useAuthStore((state) => state.user);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [content, setContent] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [secretMode, setSecretMode] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [viewing, setViewing] = useState<DisplayMessage | null>(null);
  const [dragTarget, setDragTarget] = useState<"attach" | "send" | null>(null);
  const [showPinned, setShowPinned] = useState(false);
  const [pins, setPins] = useState<DisplayMessage[]>([]);
  const [canPin, setCanPin] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<{ id: string; missing: string } | null>(null);
  const [replyToId, setReplyTo] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ content: "", secret: false });
  const editingRef = useRef<string | null>(null);
  editingRef.current = editingId;
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [menuSide, setMenuSide] = useState<"left-0" | "right-0">("left-0");
  const jumpPages = useRef(0);
  const jumpLoading = useRef(false);
  const touched = useRef<string[]>([]);
  const shown = useRef<DisplayMessage[]>([]);
  const viewerOpener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!pendingFile || !INLINE_IMAGE_TYPES.includes(pendingFile.type)) return setPreviewUrl(null);
    const url = URL.createObjectURL(pendingFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingFile]);
  const [isSending, setIsSending] = useState(false);
  const [, setError] = useToastState("error");
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [joinedOnce, setJoinedOnce] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pendingScrollAdjustment = useRef<{ height: number; top: number } | null>(null);
  const stickToBottom = useRef(true);
  const historyGeneration = useRef(0);
  const clearedAt = useRef(-Infinity);
  const latestLoad = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [context, setContext] = useState<ChatContext | null>(null);
  const [contextVersion, setContextVersion] = useState(0);
  const [contextFailed, setContextFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void graphqlRequest<{ conversation: { canWrite: boolean; issue: ContextIssue }; issue: { id: string } | null; testCases: Array<{ title: string; isApproved: boolean }> }>(CONTEXT_QUERY, { id: conversationId, page: issueId, issueId })
      .then(({ conversation: { canWrite, issue }, issue: page, testCases }) => {
        if (!active) return;
        setContextFailed(false);
        const submission = issue.latestSubmission;
        setContext({
          clientId: issue.clientId, status: issue.status, canWrite, canOpenIssue: Boolean(page),
          deliveryDeadline: issue.escrow?.deliveryDeadline ?? issue.reservation?.deliveryDeadline ?? issue.deliveryDeadline,
          delivered: submission?.status === "SUBMITTED" && !submission.changesRequested,
          criteria: testCases.filter((c) => c.isApproved).map((c) => c.title),
        });
      })
      .catch(() => { if (active) setContextFailed(true); });
    return () => { active = false; };
  }, [conversationId, issueId, user, contextVersion]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const client = io({ transports: ["websocket", "polling"], withCredentials: true });
    setSocket(client);
    setJoinedOnce(false);
    const controller = new AbortController();
    const received = touched.current;
    const loadLatest = async (replace = true) => {
      const since = received.length;
      const oldest = Math.min(...shown.current.map((message) => Date.parse(message.createdAt)));
      let generation = replace ? ++historyGeneration.current : historyGeneration.current;
      const load = ++latestLoad.current;
      try {
        let response = await graphqlRequest<HistoryResponse>(CHAT_QUERY, { conversationId, after: null }, controller.signal);
        const history = response.messages.edges.map(({ node }) => toDisplayMessage(node));
        for (let pages = 0; load === latestLoad.current && !replace && response.messages.pageInfo.hasNextPage && Date.parse(history[0]?.createdAt ?? "") > oldest; pages += 1) {
          const cursor = response.messages.pageInfo.startCursor;
          if (!cursor || pages >= 10) { replace = true; generation = ++historyGeneration.current; break; }
          response = await graphqlRequest<HistoryResponse>(CHAT_QUERY, { conversationId, after: cursor }, controller.signal);
          history.unshift(...response.messages.edges.map(({ node }) => toDisplayMessage(node)));
        }
        if (!active || generation !== historyGeneration.current || load !== latestLoad.current) return;
        const fresh = new Set(received.slice(since));
        const syncedFrom = response.messages.pageInfo.hasNextPage ? Date.parse(history[0]?.createdAt ?? "") : -Infinity;
        setMessages((current) => mergeMessages(replace ? [] : current.filter((message) => Date.parse(message.createdAt) < syncedFrom), history, current.filter((message) => fresh.has(message.id))));
        setHasOlderMessages(response.messages.pageInfo.hasNextPage);
        setHistoryCursor(response.messages.pageInfo.startCursor ?? null);
        const latest = [...history].reverse().find((message) => !message.isDeleted);
        if (latest) void graphqlRequest(`mutation Read($id: ID!, $message: ID!) { markConversationRead(conversationId: $id, throughMessageId: $message) }`, { id: conversationId, message: latest.id }).catch(() => undefined);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load chat history.");
      }
    };
    const loadPins = () => {
      const since = received.length;
      void graphqlRequest<{ canPinMessages: boolean }>(CAN_PIN_QUERY, { conversationId }, controller.signal)
        .then((response) => { if (active) setCanPin(response.canPinMessages); })
        .catch(() => undefined);
      return graphqlRequest<{ pinnedMessages: HistoryMessage[] }>(PINNED_QUERY, { conversationId }, controller.signal)
        .then((response) => {
          if (!active) return;
          const fresh = new Set(received.slice(since)), loaded = response.pinnedMessages.map(toDisplayMessage).filter((message) => Date.parse(message.createdAt) > clearedAt.current);
          const pinnedBy = new Map(loaded.map((message) => [message.id, message.pinnedById]));
          setPins((current) => mergeMessages(loaded, current.filter((message) => fresh.has(message.id))));
          setMessages((current) => current.map((message) => fresh.has(message.id) ? message : withPin(message, pinnedBy.get(message.id))));
        })
        .catch(() => undefined);
    };
    let joined = false;

    client.on("connect", () => {
      if (!active) return;
      setConnection("joining");
      setError(null);
      client.emit("conversation:join", conversationId, (joinError?: string) => {
        if (!active) return;
        if (joinError) {
          setConnection("offline");
          setError(joinError);
          return;
        }
        setConnection("ready");
        setJoinedOnce(true);
        void loadPins();
        void loadLatest(false);
        if (joined) setContextVersion((version) => version + 1);
        joined = true;
        if (kind === "ISSUE_WORK") client.emit("task:join", issueId, () => undefined);
      });
    });
    client.on("disconnect", () => {
      if (!active) return;
      setConnection("offline");
    });
    client.on("connect_error", (event) => {
      if (!active) return;
      setConnection("offline");
      setError(event.message || "Chat connection failed.");
    });
    client.on("message:modified", (message) => {
      if (!active || message.conversationId !== conversationId || Date.parse(message.createdAt) <= clearedAt.current) return;
      received.push(message.id);
      setMessages((current) => mergeMessages(current, [message]));
      setPins((current) => mergeMessages(current, [message]));
    });
    client.on("conversation:cleared", (event) => {
      if (!active || event.conversationId !== conversationId) return;
      clearedAt.current = Date.parse(event.clearedAt);
      historyGeneration.current += 1;
      const visible = (message: DisplayMessage) => Date.parse(message.createdAt) > clearedAt.current;
      setMessages((current) => current.filter(visible));
      setPins((current) => current.filter(visible));
      setHasOlderMessages(false);
      setHistoryCursor(null);
    });
    client.on("message:new", (message) => {
      if (!active || message.conversationId !== conversationId || Date.parse(message.createdAt) <= clearedAt.current) return;
      received.push(message.id);
      setMessages((current) => mergeMessages(current, [message]));
      if (document.visibilityState === "visible") void graphqlRequest(`mutation Read($id: ID!, $message: ID!) { markConversationRead(conversationId: $id, throughMessageId: $message) }`, { id: conversationId, message: message.id }).catch(() => undefined);
    });

    if (kind === "ISSUE_WORK") client.on("escrow:invalidate", () => { if (active) { void loadLatest(); void loadPins(); } });
    client.on("conversation:changed", () => { if (active) { setContextVersion((version) => version + 1); void loadPins(); onConversationChanged?.(); } });
    void loadLatest();

    return () => {
      active = false;
      controller.abort();
      if (client.connected) client.emit("conversation:leave", conversationId);
      client.disconnect();
    };
  }, [issueId, conversationId, kind, user, setError, onConversationChanged]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    const adjustment = pendingScrollAdjustment.current;
    shown.current = messages;
    if (!container) return;
    if (adjustment) {
      container.scrollTop = container.scrollHeight - adjustment.height + adjustment.top;
      pendingScrollAdjustment.current = null;
    } else if (stickToBottom.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages]);

  const loadOlderMessages = useCallback(async () => {
    if (!historyCursor || isLoadingHistory) return false;
    setIsLoadingHistory(true);
    setError(null);
    if (scrollContainerRef.current) {
      pendingScrollAdjustment.current = {
        height: scrollContainerRef.current.scrollHeight,
        top: scrollContainerRef.current.scrollTop,
      };
    }
    try {
      const generation = historyGeneration.current;
      const response = await graphqlRequest<HistoryResponse>(CHAT_QUERY, { conversationId, after: historyCursor });
      if (generation !== historyGeneration.current) { pendingScrollAdjustment.current = null; return false; }
      const older = response.messages.edges.map(({ node }) => toDisplayMessage(node));
      setMessages((current) => mergeMessages(older, current));
      setHasOlderMessages(response.messages.pageInfo.hasNextPage);
      setHistoryCursor(response.messages.pageInfo.startCursor ?? null);
      return true;
    } catch (reason) {
      pendingScrollAdjustment.current = null;
      setError(reason instanceof Error ? reason.message : "Could not load older messages.");
      return false;
    } finally {
      setIsLoadingHistory(false);
    }
  }, [historyCursor, isLoadingHistory, conversationId, setError]);
  useEffect(() => {
    if (!jumpTarget) return;
    const target = document.getElementById(`message-${jumpTarget.id}`);
    if (target) { target.scrollIntoView({ behavior: "smooth", block: "center" }); setJumpTarget(null); return; }
    if (isLoadingHistory || jumpLoading.current) return;
    if (!hasOlderMessages || !historyCursor || jumpPages.current >= 20) { setJumpTarget(null); setError(jumpTarget.missing); return; }
    jumpPages.current += 1;
    jumpLoading.current = true;
    void loadOlderMessages().then((loaded) => {
      jumpLoading.current = false;
      setJumpTarget((current) => loaded && current ? { ...current } : null);
    });
  }, [jumpTarget, messages, hasOlderMessages, historyCursor, isLoadingHistory, loadOlderMessages, setError]);

  const locked = context ? !context.canWrite : readOnly;
  const frozen = context?.status === "DISPUTED";
  const shownImage = viewing && messages.some((message) => message.id === viewing.id && !message.isDeleted) ? viewing : null;
  const replyTo = messages.find((message) => message.id === replyToId && !message.isDeleted) ?? null;
  const editing = locked || frozen ? null : messages.find((message) => message.id === editingId && !message.isDeleted) ?? null;
  const stopEdit = useCallback(() => { setEditingId(null); setContent(draft.content); setSecretMode(draft.secret); }, [draft]);
  useEffect(() => { if (editingId && !editing) stopEdit(); }, [editingId, editing, stopEdit]);
  const send = useCallback(async (event?: FormEvent, dropped?: File) => {
    event?.preventDefault();
    const attached = dropped ?? pendingFile;
    const text = dropped ? "" : content.trim();
    if (connection !== "ready" || !socket?.connected || !user || (!text && !attached) || isSending) return;
    if ((editingId && !dropped && !editing) || (secretMode && attached)) return;
    setIsSending(true);
    setError(null);
    if (!dropped) setFileError(null);
    if (editing && !dropped) {
      try {
        const { editMessage: edited } = await graphqlRequest<{ editMessage: { content: string; wasModified: boolean; editedAt: string | null } }>(`mutation EditMessage($id: ID!, $content: String!) { editMessage(id: $id, content: $content) { id content wasModified editedAt } }`, { id: editing.id, content: text });
        setMessages((current) => current.map((message) => message.id === editing.id ? { ...message, content: edited.content, wasModified: edited.wasModified, ...(edited.editedAt ? { editedAt: edited.editedAt } : {}) } : message));
        if (editingRef.current === editing.id) stopEdit();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not edit the message.");
      } finally {
        setIsSending(false);
      }
      return;
    }
    try {
      const file = attached ? await uploadFile(attached, "CHAT", issueId, conversationId) : null;
      const messageContent = text || `Shared a file: ${attached!.name}`;
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Chat server did not confirm the message. Try again.")), 15000);
        socket.emit("message:send", {
          content: secretMode && !file ? content : messageContent,
          type: file ? "FILE" : secretMode ? "SECRET" : "TEXT",
          issueId,
          conversationId,
          clientMessageId: crypto.randomUUID(),
          ...(replyTo ? { replyToId: replyTo.id } : {}),
          ...(file ?? {}),
        }, (messageError?: string) => {
          window.clearTimeout(timeout);
          if (messageError) reject(new Error(messageError));
          else resolve();
        });
      });
      if (!dropped) {
        setContent("");
        setReplyTo(null);
        setSecretMode(false);
        setPendingFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
      stickToBottom.current = true;
    } catch (reason) {
      const fileReason = CHAT_FILE_ERRORS[(reason as { code?: string }).code ?? ""];
      if (fileReason) setFileError(fileReason);
      else setError(reason instanceof Error ? reason.message : "Could not send message.");
    } finally {
      setIsSending(false);
    }
  }, [connection, content, issueId, conversationId, isSending, pendingFile, secretMode, socket, user, setError, replyTo, editing, editingId, stopEdit]);

  if (!user) return <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 text-sm text-[hsl(var(--foreground-muted))]">{t("Connect your wallet to open task chat.")}</div>;

  const statusLabel = connection === "ready" ? "Room ready" : connection === "joining" ? "Joining room" : connection === "connecting" ? "Connecting" : "Reconnecting";
  const conversationStarted = hasOlderMessages || messages.some((message) => message.type !== "SYSTEM");
  const criteriaCount = context && <><span className="mono">{context.criteria.length}</span> {context.criteria.length === 1 ? t("criterion") : t("criteria")}</>;
  const prompts = context && !locked && connection === "ready" && !secretMode && !content.trim() && !pendingFile && !conversationStarted
    ? chatPrompts({ kind: kind ?? "ISSUE_WORK", status: context.status, delivered: context.delivered, asClient: context.clientId === user.id, criteria: context.criteria }) : [];
  const canDrop = !locked && !secretMode && !editingId && connection === "ready" && !isSending;
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
  const dropZone = (target: "attach" | "send") => ({
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = canDrop ? "copy" : "none";
      if (canDrop) setDragTarget(target);
    },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragTarget(null); },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      setDragTarget(null);
      const file = event.dataTransfer.files[0];
      if (!canDrop || !file) return;
      const refused = !CHAT_FILE_TYPES.includes(uploadType(file) as never) ? CHAT_FILE_ERRORS.FILE_TYPE_NOT_ALLOWED : file.size > CHAT_MAX_FILE_SIZE_BYTES ? CHAT_FILE_ERRORS.FILE_TOO_LARGE : null;
      setFileError(refused ?? (event.dataTransfer.files.length > 1 ? "Only one file can be sent at a time." : null));
      if (refused) return;
      if (target === "attach") setPendingFile(file);
      else void send(undefined, file);
    },
  });
  const togglePin = async (message: DisplayMessage) => {
    const action = message.pinnedById ? "unpinMessage" : "pinMessage";
    const since = touched.current.length;
    try {
      const result = await graphqlRequest<Record<string, { pinnedById: string | null }>>(`mutation Pin($id: ID!) { ${action}(messageId: $id) { pinnedById } }`, { id: message.id });
      if (touched.current.slice(since).includes(message.id) || Date.parse(message.createdAt) <= clearedAt.current) return;
      touched.current.push(message.id);
      const pinnedById = result[action]?.pinnedById;
      const apply = (current: DisplayMessage[]) => current.map((item) => item.id === message.id ? withPin(item, pinnedById) : item);
      setMessages(apply);
      setPins((current) => mergeMessages(current, apply([message])));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the pin.");
    }
  };
  const recall = async (message: DisplayMessage) => {
    setMenuFor(null);
    if (!await confirmAction({ title: t("Recall this message?"), description: t("It is hidden for everyone in this chat. If a dispute is opened, an admin can still read it."), confirmLabel: t("Recall"), tone: "danger" })) return;
    try {
      await graphqlRequest(`mutation RecallMessage($id: ID!) { deleteMessage(id: $id) }`, { id: message.id });
      setMessages((current) => current.map((item) => item.id === message.id ? { ...withPin(item, null), content: "", isDeleted: true } : item));
      setPins((current) => current.filter((item) => item.id !== message.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not recall the message.");
    }
  };
  const startEdit = (message: DisplayMessage) => {
    setMenuFor(null);
    setReplyTo(null);
    setSecretMode(false);
    if (!editingId) setDraft({ content, secret: secretMode });
    setEditingId(message.id);
    setContent(message.content);
    textareaRef.current?.focus();
  };
  const snippet = (message: { isDeleted?: boolean | undefined; type: string; content: string; fileName?: string | undefined }) => message.isDeleted ? t("Recalled message") : message.type === "SECRET" ? t("Secret") : message.content || message.fileName || t("Attachment");
  const pinned = mergeMessages(pins, messages).filter((message) => message.pinnedById && !message.isDeleted);
  const sendDisabled = locked || connection !== "ready" || isSending || (!content.trim() && !pendingFile);

  return (
    <section onDragOver={(event) => { if (hasFiles(event)) event.preventDefault(); }} onDrop={(event) => { if (hasFiles(event)) { event.preventDefault(); setDragTarget(null); } }} className="overflow-hidden rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] shadow-sm" aria-label={t("Task chat")}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[hsl(var(--border))] px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[hsl(var(--background-secondary))] text-sm font-semibold text-[hsl(var(--foreground-muted))]" aria-hidden="true">{t("BR")}</span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{issueTitle || t("Task conversation")}</h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[hsl(var(--foreground-muted))]">
              <span className={`h-1.5 w-1.5 rounded-full ${connection === "ready" ? "bg-[hsl(var(--success))]" : "bg-[hsl(var(--warning))]"}`} />
              {t(statusLabel)} · {kind === "APPLICATION" ? t("Application chat") : t("Work room")}
            </p>
            {context && <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[color:var(--ink-3)]">
              <span className={`badge ${issueStatus(context.status).badge}`}>{t(issueStatus(context.status).label)}</span>
              {context.deliveryDeadline && <span>{rich("Due {deliveryDeadline}", { deliveryDeadline: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(context.deliveryDeadline)) })}</span>}
              {context.canOpenIssue ? <Link href={`/issues/${issueId}?tab=overview&checks=open`} className="text-[color:var(--link)] underline-offset-2 hover:text-[color:var(--link-h)] hover:underline">{criteriaCount}</Link> : <span>{criteriaCount}</span>}
            </p>}
            {contextFailed && <p role="alert" className="mt-1 text-xs text-[color:var(--bad)]">{t("Could not load the bounty status.")}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {kind === "ISSUE_WORK" && !locked && joinedOnce && socket && <VoiceCall socket={socket} conversationId={conversationId} />}
          <span title={t("Messages are saved to the task and can only be read by its participants.")} className="flex items-center gap-1.5 text-xs text-[hsl(var(--foreground-muted))]"><ShieldCheck className="h-4 w-4" />{" "}{t("Protected chat")}</span>
        </div>
      </header>
      {header}
      {pinned.length > 0 && <div className="border-b border-[hsl(var(--border))] px-4 py-2 text-xs sm:px-5">
        <button type="button" aria-expanded={showPinned} onClick={() => setShowPinned((open) => !open)} className="flex items-center gap-1.5 font-medium"><Pin className="h-3.5 w-3.5" />{rich("Pinned ({count})", { count: pinned.length })}</button>
        {showPinned && <ul className="mt-1.5 space-y-1">{pinned.map((item) => <li key={item.id}><button type="button" onClick={() => { jumpPages.current = 0; setJumpTarget({ id: item.id, missing: "Could not find that pinned message in the history." }); }} className="block w-full truncate text-left text-[hsl(var(--foreground-muted))] hover:underline">{item.type === "SECRET" ? t("Secret") : item.content || item.fileName || t("Attachment")}</button></li>)}</ul>}
      </div>}

      <div
        ref={scrollContainerRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 72;
        }}
        {...dropZone("send")}
        className={`h-[min(58vh,520px)] min-h-[300px] overflow-y-auto [&>:first-child]:mt-0 bg-[hsl(var(--background))] px-3 py-4 sm:px-5 ${dragTarget === "send" ? "ring-2 ring-inset ring-[hsl(var(--primary))]" : ""}`}
        aria-label={t("Messages")}
        aria-live="polite"
        aria-relevant="additions text"
      >
        {hasOlderMessages && <div className="text-center"><Button type="button" size="sm" variant="ghost" disabled={isLoadingHistory} onClick={() => void loadOlderMessages()}><ChevronUp />{isLoadingHistory ? t("Loading earlier messages…") : t("Load earlier messages")}</Button></div>}
        {messages.length === 0 && <div className="flex min-h-[230px] flex-col items-center justify-center text-center"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-[hsl(var(--card))] text-[hsl(var(--foreground-muted))]"><CircleHelp className="h-5 w-5" /></span><p className="mt-3 text-sm font-medium">{t("No messages yet")}</p><p className="mt-1 max-w-xs text-xs leading-5 text-[hsl(var(--foreground-muted))]">{t("Agree on scope, share progress and hand over the work here.")}</p></div>}
        {messages.map((message, index) => {
          if (message.type === "SYSTEM") return (
            <p key={message.id} data-message-type="SYSTEM" className="mt-4 truncate px-4 text-center text-[11px] leading-5 text-[color:var(--ink-3)]">
              <span>{t(message.content)}</span> · <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt, locale)}</time>
            </p>
          );
          const own = message.senderId === user.id;
          const joins = (a?: DisplayMessage, b?: DisplayMessage) => Boolean(a && b && a.type !== "SYSTEM" && b.type !== "SYSTEM" && a.senderId === b.senderId && Date.parse(b.createdAt) - Date.parse(a.createdAt) <= GROUP_MS);
          const first = !joins(messages[index - 1], message), last = !joins(message, messages[index + 1]);
          const parent = message.replyToId ? messages.find((item) => item.id === message.replyToId) ?? message.replyQuote : undefined;
          const actionable = !locked && !message.isDeleted;
          return (
            <article key={message.id} id={`message-${message.id}`} data-message-type={message.type} className={`flex items-end gap-2.5 ${own ? "justify-end" : "justify-start"} ${first ? "mt-4" : "mt-0.5"}`}>
              {!own && !last && <span className="w-7 shrink-0" aria-hidden />}
              {!own && last && <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[hsl(var(--card))] text-[10px] font-semibold text-[hsl(var(--foreground-muted))] ring-1 ring-[hsl(var(--border))]">
                {message.senderAvatar ? <Image src={message.senderAvatar} alt="" width={28} height={28} unoptimized className="h-full w-full object-cover" /> : initials(message.senderName || "Member")}
              </span>}
              <div className={`max-w-[min(84%,620px)] ${own ? "items-end" : "items-start"}`}>
                {first && <div className={`mb-1 flex items-center gap-2 px-1 text-[10px] text-[hsl(var(--foreground-muted))] ${own ? "justify-end" : "justify-start"}`}>
                  <span className="font-medium">{own ? t("You") : message.senderName}</span>
                  <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt, locale)}</time>
                </div>}
                {!message.isDeleted && message.replyToId && <button type="button" onClick={() => { if (!parent) { setError("The original message is no longer available."); return; } jumpPages.current = 0; setJumpTarget({ id: message.replyToId!, missing: "The original message is no longer available." }); }} className={`mb-1 block max-w-full truncate rounded-lg border-l-2 border-[hsl(var(--border))] bg-[hsl(var(--background-secondary))] px-2.5 py-1 text-left text-xs text-[hsl(var(--foreground-muted))] ${own ? "ml-auto" : ""}`}>{parent ? `${parent.senderId === user.id ? t("You") : parent.senderName ?? t("Member")}: ${snippet(parent)}` : t("Original message")}</button>}
                <div className={`group flex items-center gap-1 ${own ? "flex-row-reverse" : ""}`}>
                <div className={`min-w-0 rounded-2xl px-3.5 py-2.5 ${message.isDeleted ? "border border-dashed border-[hsl(var(--border))] text-[hsl(var(--foreground-muted))]" : own ? "rounded-br-md bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]" : "rounded-bl-md border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))]"}`}>
                  {message.isDeleted ? <>
                    <p className="text-sm italic leading-6">{own ? t("You recalled a message") : t("{name} recalled a message", { name: message.senderName || t("Member") })}</p>
                    {user?.role === "ADMIN" && (message.recalledContent || message.fileUrl) && <div className="mt-2 border-t border-dashed border-[hsl(var(--border))] pt-2 text-[hsl(var(--foreground))]">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[hsl(var(--warning))]">{t("Original, shown to admins only")}</p>
                      {message.recalledContent && <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.recalledContent}</p>}
                      {message.fileUrl && <a className="mt-1 flex items-center gap-2 text-xs underline" href={message.fileUrl} target="_blank" rel="noreferrer"><FileText className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{message.fileName || t("Open attachment")}</span></a>}
                    </div>}
                  </> : message.type === "SECRET" ? <SecretReveal messageId={message.id} /> : <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.content}</p>}
                  {!message.isDeleted && message.fileUrl && (message.fileMime && INLINE_IMAGE_TYPES.includes(message.fileMime) && !brokenImages.has(message.id)
                    ? <button type="button" className="mt-2 block" onClick={(event) => { viewerOpener.current = event.currentTarget; setViewing(message); }} aria-label={t("View {image}", { image: message.fileName || "shared image" })}><Image src={message.fileUrl} alt={message.fileName || t("Shared image")} width={480} height={360} unoptimized onError={() => setBrokenImages((current) => new Set(current).add(message.id))} className="h-auto max-h-80 w-auto max-w-full rounded-lg object-contain" /></button>
                    : <a className={`mt-2 flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs underline-offset-2 hover:underline ${own ? "border-current/25 bg-current/10" : "border-[hsl(var(--border))] text-[hsl(var(--foreground))]"}`} href={message.fileUrl} target="_blank" rel="noreferrer"><FileText className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{message.fileName || t("Open attachment")}</span>{message.fileSize != null && <span className="shrink-0 opacity-75">{formatFileSize(message.fileSize)}</span>}</a>)}
                  {!message.isDeleted && message.wasModified && <p className={`mt-2 flex items-center gap-1 text-[10px] ${own ? "opacity-75" : "text-[hsl(var(--warning))]"}`}><ShieldCheck className="h-3 w-3" />{t("Sensitive details masked")}</p>}
                </div>
                {!message.isDeleted && <div className={`relative flex shrink-0 items-center text-[hsl(var(--foreground-muted))] focus-within:opacity-100 group-hover:opacity-100 ${menuFor === message.id ? "opacity-100" : "opacity-0"}`}>
                  {actionable && <button type="button" aria-label={t("Reply")} title={t("Reply")} onClick={() => { if (editingId) stopEdit(); setReplyTo(message.id); textareaRef.current?.focus(); }} className="rounded p-1 hover:bg-[hsl(var(--background-secondary))]"><Reply className="h-3.5 w-3.5" /></button>}
                  {actionable && canPin && <button type="button" aria-label={message.pinnedById ? t("Unpin") : t("Pin")} title={message.pinnedById ? t("Unpin") : t("Pin")} onClick={() => void togglePin(message)} className="rounded p-1 hover:bg-[hsl(var(--background-secondary))]">{message.pinnedById ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}</button>}
                  <button type="button" aria-label={t("More actions")} aria-haspopup="menu" aria-expanded={menuFor === message.id} onClick={(event) => {
                    const list = scrollContainerRef.current?.getBoundingClientRect(), bar = event.currentTarget.parentElement?.getBoundingClientRect();
                    setMenuSide(list && bar && list.right - bar.left < MENU_WIDTH ? "right-0" : "left-0");
                    setMenuFor((open) => open === message.id ? null : message.id);
                  }} className="rounded p-1 hover:bg-[hsl(var(--background-secondary))]"><MoreHorizontal className="h-3.5 w-3.5" /></button>
                  {menuFor === message.id && <div role="menu" onBlur={(event) => { if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) setMenuFor(null); }} className={`absolute top-full z-10 mt-1 min-w-32 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] py-1 text-xs text-[hsl(var(--foreground))] shadow-lg ${menuSide}`}>
                    {message.type !== "SECRET" && message.content && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); void navigator.clipboard?.writeText(message.content); }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-[hsl(var(--background-secondary))]"><Copy className="h-3.5 w-3.5" />{t("Copy")}</button>}
                    {own && actionable && !frozen && message.type === "TEXT" && <button type="button" role="menuitem" onClick={() => startEdit(message)} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-[hsl(var(--background-secondary))]"><Pencil className="h-3.5 w-3.5" />{t("Edit")}</button>}
                    {own && actionable && !frozen && <button type="button" role="menuitem" onClick={() => void recall(message)} className="flex w-full items-center gap-2 px-3 py-1.5 text-[color:var(--bad)] hover:bg-[hsl(var(--background-secondary))]"><Undo2 className="h-3.5 w-3.5" />{t("Recall")}</button>}
                  </div>}
                </div>}
                </div>
                {(message.pinnedById || message.editedAt) && !message.isDeleted && <div className={`mt-1 flex items-center gap-1.5 px-1 text-[10px] text-[hsl(var(--foreground-muted))] ${own ? "justify-end" : ""}`}>
                  {message.pinnedById && <span className="flex items-center gap-0.5"><Pin className="h-3 w-3" aria-hidden />{t("Pinned")}</span>}
                  {message.editedAt && <span>{t("Edited")}</span>}
                </div>}
                {!own && message.attachmentId && <FileReport attachmentId={message.attachmentId} />}
                {own && last && <p className="mt-1 flex items-center justify-end gap-1 px-1 text-[10px] text-[hsl(var(--foreground-subtle))]"><Check className="h-3 w-3" />{t("Sent")}</p>}
              </div>
            </article>
          );
        })}
      </div>

      {locked ? <p className="border-t border-[hsl(var(--border))] bg-[hsl(var(--background-secondary))] px-4 py-3 text-xs text-[hsl(var(--foreground-muted))]" data-testid="chat-read-only">{(readOnly && readOnlyReason) || t("Read-only now. The bounty is complete, or a dispute is under review.")}</p> : <>
        {(pendingFile || fileError) && <div className="flex items-center justify-between gap-3 border-t border-[hsl(var(--border))] px-4 py-2 text-xs text-[hsl(var(--foreground-muted))]">{previewUrl && pendingFile && <Image src={previewUrl} alt={t("Preview of {name}", { name: pendingFile.name })} width={48} height={48} unoptimized className="h-12 w-12 shrink-0 rounded object-cover" />}<span className="min-w-0 flex-1">{pendingFile && <span className="block truncate">{rich("Attached: {pendingFile} · {size}", { pendingFile: pendingFile.name, size: formatFileSize(pendingFile.size) })}</span>}{fileError && <span role="alert" className="block text-[color:var(--bad)]">{fileError}</span>}</span><button type="button" onClick={() => { setPendingFile(null); setFileError(null); if (fileInputRef.current) fileInputRef.current.value = ""; }} className="rounded p-1 hover:bg-[hsl(var(--background-secondary))]" aria-label={t("Remove attachment")}><X className="h-3.5 w-3.5" /></button></div>}
        {prompts.length > 0 && <div role="group" aria-label={t("Suggested questions")} className="flex flex-wrap gap-2 border-t border-[color:var(--line)] px-3 pt-3 sm:px-4">
          {prompts.map((prompt) => <Button key={prompt} type="button" size="sm" variant="outline" className="h-auto max-w-full whitespace-normal py-1 text-left text-xs" onClick={() => { setContent(t(prompt)); textareaRef.current?.focus(); }}>{t(prompt)}</Button>)}
        </div>}
        {(replyTo || editing) && <div className="flex items-center justify-between gap-3 border-t border-[hsl(var(--border))] px-4 py-2 text-xs text-[hsl(var(--foreground-muted))]">
          <span className="min-w-0 truncate">{editing ? t("Editing message") : t("Replying to {name}: {message}", { name: replyTo!.senderId === user.id ? t("yourself") : replyTo!.senderName, message: snippet(replyTo!) })}</span>
          <button type="button" onClick={() => { if (editingId) stopEdit(); setReplyTo(null); }} className="rounded p-1 hover:bg-[hsl(var(--background-secondary))]" aria-label={editing ? t("Cancel edit") : t("Cancel reply")}><X className="h-3.5 w-3.5" /></button>
        </div>}
        <form onSubmit={send} {...dropZone("attach")} className={`flex items-end gap-2 border-t border-[hsl(var(--border))] bg-[hsl(var(--card))] p-3 sm:gap-3 sm:p-4 ${dragTarget === "attach" ? "ring-2 ring-inset ring-[hsl(var(--primary))]" : ""}`}>
          <input ref={fileInputRef} type="file" accept={CHAT_FILE_TYPES.join(",")} className="hidden" onChange={(event) => { setPendingFile(event.target.files?.[0] ?? null); setFileError(null); }} aria-label={t("Attach file")} />
          {!secretMode && !editing && <Button type="button" variant="ghost" size="icon" disabled={connection !== "ready" || isSending} onClick={() => fileInputRef.current?.click()} aria-label={t("Attach a file")}><Paperclip /></Button>}
          {kind === "ISSUE_WORK" && !pendingFile && !editing && <Button type="button" variant={secretMode ? "default" : "ghost"} size="icon" disabled={connection !== "ready" || isSending} onClick={() => setSecretMode((on) => !on)} aria-pressed={secretMode} aria-label={t("Send as secret")} title={t("Send as secret: encrypted, shown only when revealed")}><KeyRound /></Button>}
          <textarea ref={textareaRef} value={content} onChange={(event) => setContent(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (!sendDisabled) event.currentTarget.form?.requestSubmit(); } }} rows={1} maxLength={4000} placeholder={connection !== "ready" ? t("Connecting to the private room…") : secretMode ? t("Paste a key or password. Only the two of you can reveal it.") : t("Write a message…")} disabled={connection !== "ready"} className="min-h-10 max-h-28 flex-1 resize-none overflow-y-auto field-sizing-content rounded-lg border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-3 py-2.5 text-sm outline-none focus:border-[hsl(var(--primary)/0.5)] disabled:cursor-not-allowed disabled:opacity-60" />
          <Button type="submit" size="icon" disabled={sendDisabled} aria-label={t("Send message")} title={t("Send message")}><Send /></Button>
        </form>
        <p className="px-4 pb-3 text-[10px] text-[hsl(var(--foreground-subtle))]">{dragTarget ? t("Drop on the message box to attach · drop on the messages to send now") : t("Press Enter to send · Shift + Enter for a new line")}</p>
      </>}
      <Dialog.Root open={Boolean(shownImage)} onOpenChange={(open) => { if (!open) setViewing(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
          <Dialog.Content aria-describedby={undefined} onCloseAutoFocus={(event) => { event.preventDefault(); viewerOpener.current?.focus(); }} className="fixed left-1/2 top-1/2 z-50 flex max-h-[95vh] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-xl bg-[hsl(var(--card))] p-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <Dialog.Title className="min-w-0 truncate text-sm font-medium">{shownImage?.fileName || t("Shared image")}</Dialog.Title>
              <div className="flex shrink-0 items-center gap-2 text-xs">
                <a href={shownImage?.fileUrl} download={shownImage?.fileName} className="underline-offset-2 hover:underline">{t("Download")}</a>
                <Dialog.Close className="rounded p-1 hover:bg-[hsl(var(--background-secondary))]" aria-label={t("Close image")}><X className="h-4 w-4" /></Dialog.Close>
              </div>
            </div>
            {shownImage?.fileUrl && <Image src={shownImage.fileUrl} alt={shownImage.fileName || t("Shared image")} width={1600} height={1200} unoptimized className="h-auto max-h-[80vh] w-auto max-w-[90vw] object-contain" />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}


export function IssueChatRoom({ issueId, ...props }: { issueId: string; issueTitle?: string; readOnly?: boolean; readOnlyReason?: string; header?: React.ReactNode }) {
  const { t } = useUiPreferences();
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => { setId(null); setError(null); }, [issueId]);
  useEffect(() => { let active = true; void graphqlRequest<{ workConversation: string }>(`mutation WorkRoom($issue: ID!) { workConversation(issueId: $issue) }`, { issue: issueId }).then((r) => { if (active) setId(r.workConversation); }).catch((e) => { if (active && version === 0) setError(e.message); }); return () => { active = false; }; }, [issueId, version]);
  return id ? <ChatRoom key={id} issueId={issueId} conversationId={id} kind="ISSUE_WORK" onConversationChanged={refresh} {...props} /> : <p role={error ? "alert" : "status"}>{error ?? t("Loading conversation…")}</p>;
}
