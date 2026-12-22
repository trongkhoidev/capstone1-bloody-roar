"use client";

import { useToastState } from "@/lib/toast";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ImagePlus, MessageCircle, Send, X, LogIn, Reply } from "lucide-react";
import { uploadFile } from "@/lib/upload";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ImageZoom } from "@/components/ui/image-zoom";

const ConnectModal = dynamic(() => import("@/components/auth/connect-modal").then((m) => m.ConnectModal), { ssr: false });

const COMMENTS_QUERY = `query IssueComments($issueId: String!) {
  issueComments(issueId: $issueId) {
    id parentId body createdAt user { id name avatar role walletAddress }
  }
}`;
const ADD_COMMENT = `mutation AddIssueComment($input: CreateIssueCommentInput!) {
  createIssueComment(input: $input) {
    id parentId body createdAt user { id name avatar role walletAddress }
  }
}`;

type IssueComment = {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  user: { id: string; name?: string | null; avatar?: string | null; role: string; walletAddress: string };
};

const IMAGE_MD = /!\[image\]\((\S+?)\)/g;
const COMMENT_LIMIT = 1200;
type CommentDraft = { body: string; images: { url: string; name: string }[] };
const EMPTY_DRAFT: CommentDraft = { body: "", images: [] };

// Pictures are stored as ![image](url); only our own upload URLs render as images.
function CommentBody({ text }: { text: string }) {
  const { t } = useUiPreferences();
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(IMAGE_MD)) {
    parts.push(text.slice(last, match.index));
    const url = match[1] ?? "";
    let own = false;
    try { const parsed = new URL(url, window.location.origin); own = parsed.origin === window.location.origin && parsed.pathname === "/api/uploads" && parsed.searchParams.has("key"); } catch { /* not a URL */ }
    parts.push(own ? <span key={match.index} className="my-2 block"><ImageZoom src={url} alt={t("Attached")} className="max-h-72 max-w-full rounded-lg border border-[hsl(var(--border))]" /></span> : match[0]);
    last = (match.index ?? 0) + match[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

function CommentItem({ comment, ownerId, onReply, busy }: { comment: IssueComment; ownerId: string; onReply?: () => void; busy?: boolean }) {
  const { t, locale } = useUiPreferences();
  return (
    <article id={`comment-${comment.id}`} tabIndex={-1} className="flex scroll-mt-20 items-start gap-3 rounded-xl focus:outline focus:outline-2 focus:outline-offset-4 focus:outline-[var(--link)]">
      <div aria-hidden="true" className="shrink-0">
        <Avatar user={comment.user} size={comment.parentId ? 28 : 36} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="w-fit max-w-full rounded-2xl rounded-tl-md border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <Link href={`/users/${comment.user.id}`} className="hover:underline"><strong className="text-[var(--ink)] [overflow-wrap:anywhere]">{comment.user.name || `${comment.user.walletAddress.slice(0, 6)}…${comment.user.walletAddress.slice(-4)}`}</strong></Link>
            {(comment.user.role === "ADMIN" || comment.user.id === ownerId) && <span className="rounded-full bg-[var(--tag-bg)] px-2 py-0.5 text-xs font-medium text-[var(--tag-ink)]">{comment.user.role === "ADMIN" ? t("Admin") : t("Owner")}</span>}
          </div>
          <p className="mt-0.5 whitespace-pre-wrap text-sm leading-6 text-[var(--ink-2)] [overflow-wrap:anywhere]"><CommentBody text={comment.body} /></p>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 text-xs text-[var(--ink-3)]">
          <time dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</time>
          {onReply && <button id={`reply-to-${comment.id}`} type="button" className="font-semibold text-[var(--link)] hover:underline disabled:opacity-50" disabled={busy} onClick={onReply}><Reply aria-hidden="true" />{t("Reply")}</button>}
        </div>
      </div>
    </article>
  );
}

export function IssueComments({ issueId, ownerId, focus, refreshKey, onCountChange, onViewed }: {
  issueId: string;
  ownerId: string;
  focus: { commentId?: string; notificationIds?: string[] } | null;
  refreshKey: string;
  onCountChange: (count: number) => void;
  onViewed: (ids: string[]) => void;
}) {
  const user = useAuthStore((state) => state.user);
  const { t } = useUiPreferences();
  const [comments, setComments] = useState<IssueComment[] | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CommentDraft>>({});
  const draftKey = replyTo ?? "";
  const { body, images } = drafts[draftKey] ?? EMPTY_DRAFT;
  const postBody = [body.trim(), ...images.map(({ url }) => `![image](${url})`)].filter(Boolean).join("\n");
  const tooLong = postBody.length > COMMENT_LIMIT;
  const replyField = useRef<HTMLTextAreaElement>(null);
  const [loading, setLoading] = useState(true);
  const [loadedFocus, setLoadedFocus] = useState<typeof focus>(null);
  const focused = useRef<typeof focus>(null);
  const [saving, setSaving] = useState(false);
  const [, setError] = useToastState("error");
  const [loginOpen, setLoginOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const busy = saving || uploading;
  const canPost = !busy && !tooLong && postBody.length >= 2;

  const updateDraft = (update: (draft: CommentDraft) => CommentDraft) =>
    setDrafts((current) => ({ ...current, [draftKey]: update(current[draftKey] ?? EMPTY_DRAFT) }));

  useEffect(() => {
    if (replyTo) replyField.current?.focus();
  }, [replyTo]);

  const attachImages = async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    setUploading(true); setError(null);
    try {
      for (const file of images) {
        const { fileUrl } = await uploadFile(file, "COMMENT_IMAGE");
        if (!fileUrl) throw new Error("Could not load the uploaded picture.");
        updateDraft((draft) => ({ ...draft, images: [...draft.images, { url: fileUrl, name: file.name }] }));
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload the picture."); }
    finally { setUploading(false); }
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void graphqlRequest<{ issueComments: IssueComment[] }>(COMMENTS_QUERY, { issueId }, controller.signal)
      .then(({ issueComments }) => {
        if (controller.signal.aborted) return;
        const ids = new Set(issueComments.map((comment) => comment.id));
        setComments((current) => [...issueComments, ...(current ?? []).filter((comment) => !ids.has(comment.id))]);
        setLoadedFocus(focus);
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load comments."); })
      .finally(() => {
        if (controller.signal.aborted) return;
        setLoading(false);
      });
    return () => controller.abort();
  }, [issueId, focus, refreshKey, setError]);

  useEffect(() => { if (comments) onCountChange(comments.length); }, [comments, onCountChange]);

  useEffect(() => {
    if (loading || !focus || loadedFocus !== focus || focused.current === focus) return;
    focused.current = focus;
    const comment = focus.commentId ? document.getElementById(`comment-${focus.commentId}`) : null;
    const target = comment ?? document.getElementById("issue-comments-heading");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "start" });
    if (focus.notificationIds?.length) onViewed(focus.notificationIds);
  }, [focus, loadedFocus, loading, onViewed]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !canPost) return;
    setSaving(true);
    setError(null);
    try {
      const result = await graphqlRequest<{ createIssueComment: IssueComment }>(ADD_COMMENT, { input: { issueId, body: postBody, ...(replyTo ? { parentId: replyTo } : {}) } });
      setComments((current) => current?.some((comment) => comment.id === result.createIssueComment.id) ? current : [...(current ?? []), result.createIssueComment]);
      updateDraft(() => EMPTY_DRAFT);
      if (replyTo) {
        setReplyTo(null);
        requestAnimationFrame(() => document.getElementById(`comment-${result.createIssueComment.id}`)?.focus());
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this comment.");
    } finally {
      setSaving(false);
    }
  };

  const roots: IssueComment[] = [];
  const repliesByParent = new Map<string, IssueComment[]>();
  for (const comment of comments ?? []) {
    if (!comment.parentId) {
      roots.push(comment);
      continue;
    }
    const replies = repliesByParent.get(comment.parentId) ?? [];
    replies.push(comment);
    repliesByParent.set(comment.parentId, replies);
  }

  const placeholder = replyTo ? t("Write a reply…") : t("commentPlaceholder");
  const composer = user && (
    <form onSubmit={submit} className={replyTo ? "w-full" : "mt-5 border-t border-[hsl(var(--border))] pt-4"}>
      <label htmlFor="issue-comment-input" className="sr-only">{placeholder}</label>
      <textarea id="issue-comment-input" ref={replyTo ? replyField : undefined} value={body} readOnly={saving}
        onChange={(event) => {
          const value = event.target.value;
          updateDraft((draft) => ({ ...draft, body: value }));
        }}
        onPaste={(event) => {
          const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
          if (images.length) { event.preventDefault(); if (!busy) void attachImages(images); }
        }}
        maxLength={COMMENT_LIMIT} rows={replyTo ? 2 : 3} placeholder={placeholder}
        aria-describedby={tooLong ? "issue-comment-limit" : undefined}
        className="w-full resize-y rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background-secondary))] p-3 text-sm outline-none focus:border-[hsl(var(--primary)/0.5)]" />
      {images.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label={t("Attached images")}>
          {images.map(({ url, name }) => (
            <li key={url} className="relative">
              <Image src={url} alt={name} width={88} height={88} unoptimized className="h-[88px] w-[88px] rounded-lg border border-[var(--line)] bg-[var(--surface-2)] object-cover" />
              <button type="button" aria-label={t("Remove {name}", { name })} disabled={busy} onClick={() => updateDraft((draft) => ({ ...draft, images: draft.images.filter((image) => image.url !== url) }))}
                className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] shadow-sm hover:bg-[var(--surface-2)] disabled:opacity-50">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {tooLong && <p id="issue-comment-limit" className="mt-2 text-xs text-[var(--bad)]">{t("Shorten the comment or remove an image to stay within the limit.")}</p>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[hsl(var(--foreground-muted))] hover:text-[hsl(var(--foreground))]">
            <ImagePlus className="h-4 w-4" />{uploading ? t("Uploading…") : t("Add image")}
            <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={(event) => { void attachImages(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
          </label>
          <span className="text-xs text-[hsl(var(--foreground-subtle))]">{`${body.length}/${COMMENT_LIMIT} · ${t("paste a screenshot to attach")}`}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {replyTo && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
            document.getElementById(`reply-to-${replyTo}`)?.focus();
            setReplyTo(null);
          }}><X />{t("cancel")}</Button>}
          <Button type="submit" size="sm" disabled={!canPost}><Send />{replyTo ? t("Post reply") : t("addComment")}</Button>
        </div>
      </div>
    </form>
  );

  return (
    <section className="glass rounded-xl p-5 sm:p-7" aria-labelledby="issue-comments-heading">
      <div className="flex items-center gap-2">
        <MessageCircle className="h-5 w-5 text-[hsl(var(--primary))]" />
        <h2 id="issue-comments-heading" tabIndex={-1} className="scroll-mt-20 font-outfit text-xl font-bold">{t("comments")}</h2>
        {comments && <span className="rounded-full bg-[hsl(var(--background-secondary))] px-2 py-0.5 text-xs text-[hsl(var(--foreground-muted))]">{comments.length}</span>}
      </div>

      <div className="mt-4 space-y-4">
        {loading && !comments ? <div className="h-16 animate-pulse rounded-lg bg-[hsl(var(--muted))]" /> : roots.length ? roots.map((comment) => {
          const replies = repliesByParent.get(comment.id);
          const replying = replyTo === comment.id;
          return (
            <div key={comment.id}>
              <CommentItem comment={comment} ownerId={ownerId} busy={busy} onReply={() => {
                if (!user) setLoginOpen(true);
                else if (replying) replyField.current?.focus();
                else setReplyTo(comment.id);
              }} />
              {(replies?.length || replying) && <div role="group" aria-label={t("Replies")} className="ml-4 mt-3 space-y-3 border-l border-[var(--line)] pl-3 sm:ml-5 sm:pl-6">
                {replies?.map((reply) => <CommentItem key={reply.id} comment={reply} ownerId={ownerId} />)}
                {replying && composer}
              </div>}
            </div>
          );
        }) : comments && <p className="py-5 text-sm text-[hsl(var(--foreground-muted))]">{t("noComments")}</p>}
      </div>

      {user ? !replyTo && composer : <div className="mt-5 border-t border-[hsl(var(--border))] pt-4">
        <Button variant="outline" size="sm" onClick={() => setLoginOpen(true)}><LogIn />{t("signInToComment")}</Button>
      </div>}
      {!user && loginOpen && <ConnectModal isOpen onClose={() => setLoginOpen(false)} />}
    </section>
  );
}
