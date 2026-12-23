"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ArrowLeft, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { io } from "socket.io-client";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore, useAuthStoreApi } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { Button } from "@/components/ui/button";
import { chatReadOnlyReason } from "@/lib/chat-access";
import { confirmAction } from "@/lib/confirm";
import { ChatRoom } from "./chat-room";

type Conversation = { id: string; kind: "ISSUE_WORK" | "APPLICATION"; issueId: string; issue: { title: string; status: string }; applicationStatus: string | null; counterpart: { name: string | null; walletAddress: string } | null; lastMessage: { content: string; type: string } | null; lastMessageAt: string | null; unreadCount: number; canWrite: boolean };
const FIELDS = "id kind issueId issue { title status } applicationStatus counterpart { name walletAddress } lastMessage { content type } lastMessageAt unreadCount canWrite";
const QUERY = `query Inbox($after: ID) { myConversations(first: 30, after: $after) { ${FIELDS} } }`;
const ONE = `query InboxConversation($id: ID!) { conversation(id: $id) { ${FIELDS} } }`;
export function InboxView() {
  const { t } = useUiPreferences();
  const authStore = useAuthStoreApi();
  const user = useAuthStore((s) => s.user), { theme, locale } = useUiPreferences(), params = useSearchParams();
  const [cachedRows, setRows] = useState<Conversation[]>([]), [loadedFor, setLoadedFor] = useState<string | null>(null), [selected, setSelected] = useState<string | null>(params.get("c"));
  const [fetched, setFetched] = useState<Conversation | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false), [error, setError] = useState<string | null>(null), [more, setMore] = useState(false);
  const rows = loadedFor === user?.id ? cachedRows : [];
  const latestLoad = useRef(0);
  const load = useCallback(async (after?: string) => {
    const actorId = user?.id; if (!actorId) return;
    const ticket = after ? latestLoad.current : ++latestLoad.current;
    try {
      const result = await graphqlRequest<{ myConversations: Conversation[] }>(QUERY, { after: after ?? null });
      if (authStore.getState().user?.id !== actorId || ticket !== latestLoad.current) return;
      setLoadedFor(actorId);
      setRows((current) => after ? [...current, ...result.myConversations.filter((r) => !current.some((c) => c.id === r.id))] : result.myConversations);
      setMore(result.myConversations.length === 30); setError(null);
    } catch (e) { if (authStore.getState().user?.id !== actorId) return; setLoadedFor(actorId); setError(e instanceof Error ? e.message : "Could not load messages"); }
  }, [authStore, user?.id]);
  useEffect(() => {
    setRows([]);
    if (!user) return;
    void load(); const socket = io({ withCredentials: true });
    socket.on("connect", () => void load()); socket.on("inbox:update", () => void load());
    return () => { socket.disconnect(); };
  }, [user, load]);
  useEffect(() => { setSelected(params.get("c")); }, [params]);
  const listed = rows.find((r) => r.id === selected), isListed = Boolean(listed);
  useEffect(() => {
    setFetched(null);
    if (!selected || isListed || !user) return;
    let live = true;
    graphqlRequest<{ conversation: Conversation }>(ONE, { id: selected }).then((r) => { if (live) setFetched(r.conversation); }, () => undefined);
    return () => { live = false; };
  }, [selected, isListed, user]);
  const active = listed ?? (fetched?.id === selected ? fetched : undefined);
  const open = (id: string | null) => { setSelected(id); window.history.replaceState(null, "", id ? `/messages?c=${encodeURIComponent(id)}` : "/messages"); };
  const remove = async (row: Conversation) => {
    if (!await confirmAction({ title: t("Delete this conversation?"), description: t("The history is removed for you only; the other person keeps it."), confirmLabel: t("Delete"), tone: "danger" })) return;
    try {
      await graphqlRequest(`mutation ClearConversation($id: ID!) { clearConversation(conversationId: $id) }`, { id: row.id });
      if (selected === row.id) open(null);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not delete the conversation"); }
  };
  const nameOf = (row: Conversation) => row.counterpart?.name || row.counterpart?.walletAddress.slice(0, 10) || "Participant";
  if (!user) return <main className="mx-auto max-w-4xl px-4 py-16"><AuthRequiredPanel title={t("Your conversations")} description={t("Connect your wallet to read messages from clients and applicants.")} actionLabel="Connect wallet" /></main>;
  return <main className={`br mx-auto max-w-6xl px-4 py-8 ${theme === "dark" ? "dark" : ""}`}>
    <h1 className="mb-5 text-2xl font-bold">{t("Messages")}</h1>
    {error && loadedFor === user.id && <p role="alert">{t(error)}</p>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[320px_minmax(0,1fr)]">
      <aside className={`rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 ${selected ? "hidden md:block" : ""}`}>
        <label className="mb-4 flex gap-2 text-sm"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />{t("Unread only")}</label>
        {rows.filter((r) => !unreadOnly || r.unreadCount > 0).map((row) => <div key={row.id} className="group relative mb-2"><button data-testid={`conversation-${row.id}`} onClick={() => open(row.id)} className={`block w-full rounded-lg border p-3 pr-10 text-left ${selected === row.id ? "border-[var(--link)] bg-[var(--tag-bg)]" : "border-[var(--line)]"}`}>
          <span className="flex justify-between gap-2 text-sm font-semibold"><span>{nameOf(row)}</span>{row.unreadCount > 0 && <span aria-label={t("{count} unread messages", { count: row.unreadCount })}>{row.unreadCount}</span>}</span>
          <span className="mt-1 block truncate text-xs text-[var(--ink-3)]">{row.issue.title}</span><span className="mt-2 block truncate text-sm">{row.lastMessage?.type === "SECRET" ? t("Secret") : row.lastMessage?.type === "SYSTEM" ? t(row.lastMessage.content ?? "") : row.lastMessage?.content || t("No messages yet")}</span>
          {row.lastMessageAt && <time className="mt-1 block text-xs text-[var(--ink-3)]" dateTime={row.lastMessageAt}>{new Date(row.lastMessageAt).toLocaleString(locale)}</time>}
        </button><button type="button" aria-label={t("Delete conversation with {name}", { name: nameOf(row) })} title={t("Delete conversation")} onClick={() => void remove(row)} className="absolute right-2 top-2 rounded p-1.5 text-[var(--ink-3)] opacity-0 hover:bg-[var(--tag-bg)] hover:text-[color:var(--bad)] focus:opacity-100 group-hover:opacity-100"><Trash2 className="h-4 w-4" /></button></div>)}
        {!rows.length && <p className="text-sm text-[var(--ink-3)]">{t("No conversations yet. Open a chat from an application or assigned task.")}</p>}
        {more && <Button variant="outline" onClick={() => void load(rows.at(-1)?.id)}><ChevronDown />{t("Load more")}</Button>}
      </aside>
      <section className={!selected ? "hidden md:block" : ""}>
        {selected && <Button variant="ghost" className="mb-3 md:hidden" onClick={() => open(null)}><ArrowLeft />{t("Back to conversations")}</Button>}
        {active ? <ChatRoom key={active.id} issueId={active.issueId} conversationId={active.id} issueTitle={active.issue.title} readOnly={!active.canWrite} readOnlyReason={chatReadOnlyReason({ kind: active.kind, issueStatus: active.issue.status, applicationStatus: active.applicationStatus, isAdmin: user?.role === "ADMIN" })} kind={active.kind} /> : <p className="rounded-xl border border-[var(--line)] p-6 text-sm">{selected ? t("This conversation is unavailable or on a later page.") : t("Choose a conversation.")}</p>}
      </section>
    </div>
  </main>;
}
