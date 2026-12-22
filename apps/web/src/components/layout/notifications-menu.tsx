"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore, useAuthStoreApi } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";

const NOTIFICATIONS_QUERY = `query Notifications { unreadNotificationCount notifications(first: 20) { id type title body isRead link createdAt } }`;
const UNREAD_IDS_QUERY = `query UnreadNotificationIds { unreadNotificationIds }`;
const MARK_READ = `mutation MarkNotificationRead($id: ID!) { markNotificationRead(id: $id) { id isRead } }`;
const MARK_ALL_READ = `mutation MarkAllNotificationsRead($ids: [String!]!) { markAllNotificationsRead(ids: $ids) }`;
type Notification = { id: string; type: string; title: string; body: string; isRead: boolean; link?: string | null; createdAt: string };
type NotificationData = { unreadNotificationCount: number; notifications: Notification[] };

export function NotificationsMenu() {
  const { t, locale } = useUiPreferences();
  const authStore = useAuthStoreApi();
  const user = useAuthStore((state) => state.user);
  const userId = user?.id;
  const [isMounted, setIsMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const key = ["notifications", userId] as const;
  const { data } = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => graphqlRequest<NotificationData>(NOTIFICATIONS_QUERY, {}, signal),
    enabled: Boolean(user),
  });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!userId) return;
    const queryKey = ["notifications", userId];
    const events = new EventSource("/api/notifications/events");
    let timer: number | undefined;
    let opened = false;
    const hadCache = queryClient.getQueryData(queryKey) !== undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey }), 250);
    };
    events.onopen = () => { if (opened || hadCache) schedule(); opened = true; };
    events.addEventListener("notification", schedule);
    return () => { window.clearTimeout(timer); events.close(); };
  }, [queryClient, userId]);

  useEffect(() => {
    const close = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (!isMounted || !user) return null;

  const markRead = async (notification: Notification) => {
    if (notification.isRead) return;
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData<NotificationData>(key, (current) => current && ({
      ...current,
      unreadNotificationCount: Math.max(0, current.unreadNotificationCount - 1),
      notifications: current.notifications.map((item) => item.id === notification.id ? { ...item, isRead: true } : item),
    }));
    try {
      await graphqlRequest(MARK_READ, { id: notification.id });
    } catch {
      queryClient.setQueryData<NotificationData>(key, (current) => {
        if (!current || !current.notifications.some((item) => item.id === notification.id && item.isRead)) return current;
        return { ...current, unreadNotificationCount: current.unreadNotificationCount + 1,
          notifications: current.notifications.map((item) => item.id === notification.id ? { ...item, isRead: false } : item) };
      });
    } finally {
      if (authStore.getState().user?.id === user.id) void queryClient.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label={data?.unreadNotificationCount ? t("Notifications, {count} unread", { count: data.unreadNotificationCount }) : t("Notifications")} aria-expanded={open} className="ibtn">
        <Bell className="h-4 w-4" />
        {!!data?.unreadNotificationCount && <span className="n mono">{data.unreadNotificationCount > 9 ? "9+" : data.unreadNotificationCount}</span>}
      </button>
      {open && <section className="fixed inset-x-2 top-14 z-50 mt-1 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 overflow-hidden rounded-xl border border-[hsl(var(--card-border))] bg-[hsl(var(--card))] shadow-[var(--shadow-lg)]" aria-label={t("Notifications")}>
        <header className="flex items-center justify-between border-b border-[hsl(var(--border))] px-4 py-3"><div><h2 className="text-sm font-semibold">{t("Notifications")}</h2><p className="text-xs text-[hsl(var(--foreground-subtle))]">{t("{count} unread", { count: data?.unreadNotificationCount ?? 0 })}</p></div><button type="button" onClick={async () => { try { const { unreadNotificationIds } = await graphqlRequest<{ unreadNotificationIds: string[] }>(UNREAD_IDS_QUERY); await graphqlRequest(MARK_ALL_READ, { ids: unreadNotificationIds }); await queryClient.invalidateQueries({ queryKey: key }); } catch { /* Ignore transient failure. */ } }} className="inline-flex items-center gap-1 text-xs text-[hsl(var(--ring))] hover:underline"><CheckCheck className="h-3 w-3" />{t("Mark all read")}</button></header>
        <div className="max-h-[min(65vh,28rem)] overflow-y-auto">{!data?.notifications.length ? <p className="px-4 py-8 text-center text-xs text-[hsl(var(--foreground-muted))]">{t("Nothing new.")}</p> : data.notifications.map((item) => <Link key={item.id} href={item.link || "/dashboard"} onClick={() => { void markRead(item); setOpen(false); }} className={`block border-b border-[hsl(var(--border)/0.6)] px-4 py-3 transition hover:bg-[hsl(var(--background-secondary))] ${item.isRead ? "opacity-70" : "bg-[hsl(var(--ring)/0.04)]"}`}><div className="flex gap-2"><span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${item.isRead ? "bg-transparent" : "bg-[hsl(var(--ring))]"}`} /><div><p className="text-xs font-semibold">{t(item.title)}</p><p className="mt-1 line-clamp-2 text-xs leading-4 text-[hsl(var(--foreground-muted))]">{t(item.body)}</p><time className="mt-1 block text-xs text-[hsl(var(--foreground-subtle))]">{new Date(item.createdAt).toLocaleString(locale)}</time></div></div></Link>)}</div>
      </section>}
    </div>
  );
}
