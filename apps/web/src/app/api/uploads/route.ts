import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ALLOWED_FILE_TYPES, CHAT_FILE_TYPES, CHAT_MAX_FILE_SIZE_BYTES, MAX_FILE_SIZE_BYTES } from "@bloody-roar/shared";
import { tokenFromRequest, verifyJWT } from "@/lib/auth";
import { prisma, type AttachmentPurpose } from "@bloody-roar/database";
import { accessibleConversation } from "@/lib/conversations";
import { canReadConversation } from "@/lib/chat-access";
import { canReadIssueChat } from "@/lib/chat-access";
import { getS3Storage, localUploadPath } from "@/lib/storage";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { chatQuotaAllows } from "@/lib/chat-quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FILE_NAME_LIMIT = 160;
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
// The browser shrinks avatars to 256px WebP (~20 KB); anything bigger or in another format is refused.
const PROFILE_AVATAR_MAX_BYTES = 256 * 1024;
const UPLOAD_PURPOSES = ["ISSUE_IMAGE", "DELIVERY", "EVIDENCE", "AVATAR", "COMMENT_IMAGE", "SOURCE", "CHAT", "CREDENTIAL"] as const;
const CREDENTIAL_FILE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

const INLINE_CHAT_IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const ISSUE_SELECT = { id: true, clientId: true, developerId: true, status: true, hiddenAt: true } as const;

function safeFileName(value: string) {
  const base = path
    .basename(value)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, FILE_NAME_LIMIT);
  return base || "upload.bin";
}

export async function POST(request: Request) {
  const token = tokenFromRequest(request);
  const user = token ? await verifyJWT(token) : null;
  if (!user || user.isBanned)
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const limit = rateLimit(`upload:${user.id}`, { limit: 20, windowMs: 60_000 });
  if (!limit.ok) return tooManyRequests(limit.retryAfterMs);

  const body = (await request.json().catch(() => null)) as {
    fileName?: string;
    fileType?: string;
    fileSize?: number;
    purpose?: string;
    issueId?: string;
    conversationId?: string;
  } | null;
  const fileName = typeof body?.fileName === "string" ? safeFileName(body.fileName) : "";
  const fileType = body?.fileType;
  const fileSize = body?.fileSize;
  if (
    !fileName ||
    typeof fileType !== "string" ||
    !ALLOWED_FILE_TYPES.includes(fileType as never)
  ) {
    return NextResponse.json({ error: "File type is not supported" }, { status: 400 });
  }
  if (!Number.isInteger(fileSize) || !fileSize || fileSize <= 0 || fileSize > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: "File must be smaller than 50 MB" }, { status: 400 });
  }
  const purpose = body?.purpose;
  if (typeof purpose !== "string" || !UPLOAD_PURPOSES.includes(purpose as UploadPurpose)) {
    return NextResponse.json({ error: "Upload purpose is not supported" }, { status: 400 });
  }
  if ((purpose === "AVATAR" || purpose === "COMMENT_IMAGE") && (!fileType.startsWith("image/") || fileSize > AVATAR_MAX_BYTES)) {
    return NextResponse.json({ error: "Avatars and comment pictures must be images up to 5 MB" }, { status: 400 });
  }

  if (purpose === "AVATAR" && (!["image/webp", "image/jpeg", "image/png"].includes(fileType) || fileSize > PROFILE_AVATAR_MAX_BYTES)) {
    return NextResponse.json({ error: "Avatars must be a JPG, PNG or WebP image up to 256 KB" }, { status: 400 });
  }
  if (purpose === "CREDENTIAL" && (!CREDENTIAL_FILE_TYPES.includes(fileType) || fileSize > AVATAR_MAX_BYTES)) {
    return NextResponse.json({ error: "Certificates must be a PDF, PNG, JPG or WebP file up to 5 MB" }, { status: 400 });
  }
  if (purpose === "CHAT" && !CHAT_FILE_TYPES.includes(fileType as never)) {
    return NextResponse.json({ error: "This file type can't be sent in chat", code: "FILE_TYPE_NOT_ALLOWED" }, { status: 400 });
  }
  if (purpose === "CHAT" && fileSize > CHAT_MAX_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: "Chat files must be 10 MB or smaller", code: "FILE_TOO_LARGE" }, { status: 400 });
  }

  // Delivery and evidence belong to one task; only its client or developer may attach them.
  let issueId: string | null = null;
  if (purpose === "DELIVERY" || purpose === "EVIDENCE" || purpose === "SOURCE") {
    if (typeof body?.issueId !== "string" || !body.issueId)
      return NextResponse.json({ error: "issueId is required for this upload" }, { status: 400 });
    const issue = await prisma.issue.findUnique({
      where: { id: body.issueId },
      select: { clientId: true, developerId: true, status: true },
    });
    if (!issue || (issue.clientId !== user.id && issue.developerId !== user.id))
      return NextResponse.json({ error: "You cannot upload to this task" }, { status: 403 });
    if (purpose === "SOURCE" && (issue.clientId !== user.id || issue.status !== "OPEN" || fileType !== "application/zip"))
      return NextResponse.json({ error: "Only the owner of an open task can upload source ZIPs" }, { status: 403 });
    issueId = body.issueId;
  }

  let conversationId: string | null = null;
  if (purpose === "CHAT") {
    if (!body?.conversationId) return NextResponse.json({ error: "conversationId is required" }, { status: 400 });
    try { const room = await accessibleConversation(prisma, body.conversationId, user, true); conversationId = room.id; issueId = room.issueId; }
    catch { return NextResponse.json({ error: "You cannot upload to this conversation" }, { status: 403 }); }
  }

  const key = `${user.id}/${randomUUID()}-${fileName}`;
  const s3 = getS3Storage();
  if (!s3 && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "S3 storage is not configured" }, { status: 503 });
  }

  const origin = new URL(request.url).origin;
  const fileUrl = `${origin}/api/uploads?key=${encodeURIComponent(key)}`;
  const attachment = await prisma.$transaction(async (tx) => purpose === "CHAT" && !(await chatQuotaAllows(tx, user.id, fileSize)) ? null : tx.attachment.create({
    data: {
      issueId,
      conversationId,
      uploaderId: user.id,
      fileName,
      fileUrl,
      fileSize,
      fileMime: fileType,
      purpose: purpose as AttachmentPurpose,
      status: "PENDING",
    },
  }));
  if (!attachment) return NextResponse.json({ error: "Daily chat upload limit reached", code: "RATE_LIMITED" }, { status: 429 });

  if (s3) {
    const command = new PutObjectCommand({
      Bucket: s3.bucket,
      Key: key,
      ContentType: fileType,
      ContentLength: fileSize,
      Metadata: { uploader: user.id },
    });
    const uploadUrl = await getSignedUrl(s3.client, command, {
      expiresIn: 300,
    });
    return NextResponse.json({ attachmentId: attachment.id, uploadUrl, fileUrl, key, expiresIn: 300 });
  }

  // Local development fallback keeps the app usable without cloud credentials.
  return NextResponse.json({ attachmentId: attachment.id, uploadUrl: fileUrl, fileUrl, key, expiresIn: 300 });
}

export async function PUT(request: Request) {
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  const token = tokenFromRequest(request);
  const user = token ? await verifyJWT(token) : null;
  if (!user || user.isBanned)
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (
    !key ||
    !key.startsWith(`${user.id}/`) ||
    key.includes("..") ||
    key.includes("\\") ||
    key.split("/").length !== 2
  ) {
    return NextResponse.json({ error: "Invalid upload key" }, { status: 403 });
  }
  if (process.env.NODE_ENV === "production" || getS3Storage()) {
    return NextResponse.json({ error: "Local upload endpoint is disabled" }, { status: 404 });
  }
  const fileType = request.headers.get("content-type") || "application/octet-stream";
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (!ALLOWED_FILE_TYPES.includes(fileType as never) || contentLength > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: "File type or size is not supported" }, { status: 400 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: "File must be smaller than 50 MB" }, { status: 400 });
  }
  const localPath = localUploadPath(key);
  if (!localPath) return NextResponse.json({ error: "Invalid upload path" }, { status: 400 });
  const { destination } = localPath;
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes, { flag: "wx" });
  return NextResponse.json({ uploaded: true });
}

// Who may download an attachment, by purpose (P1-30b). Guests can only see avatars and public issue images.
async function canDownload(
  attachment: { purpose: AttachmentPurpose | null; issueId: string | null; uploaderId: string },
  issue: { id: string; clientId: string; developerId: string | null; status: string; hiddenAt: Date | null } | null,
  user: { id: string; role: string } | null,
): Promise<boolean> {
  switch (attachment.purpose) {
    case "AVATAR":
    case "COMMENT_IMAGE":
      return true;
    case "ISSUE_IMAGE":
      if (!attachment.issueId) return Boolean(user && user.id === attachment.uploaderId);
      if (!issue) return false;
      // A hidden task keeps its images for the people who can still open the task.
      if (!issue.hiddenAt) return true;
      return Boolean(user && (user.role === "ADMIN" || issue.clientId === user.id || issue.developerId === user.id));
    case "SOURCE":
      return Boolean(user && issue && (issue.clientId === user.id || issue.developerId === user.id));
    case "CREDENTIAL":
      return Boolean(user && (user.id === attachment.uploaderId || user.role === "ADMIN"));
    case "DELIVERY":
      return Boolean(user && issue && (issue.clientId === user.id || issue.developerId === user.id));
    case "EVIDENCE": {
      if (!user || !issue) return false;
      if (issue.clientId === user.id || issue.developerId === user.id) return true;
      if (user.role !== "ADMIN") return false;
      return Boolean(await prisma.dispute.findUnique({ where: { issueId: issue.id }, select: { id: true } }));
    }
    default:
      return Boolean(user && issue && canReadIssueChat(issue, user as never));
  }
}

export async function GET(request: Request) {
  const token = tokenFromRequest(request);
  const user = token ? await verifyJWT(token) : null;
  const key = new URL(request.url).searchParams.get("key");
  if (!key || key.includes("..") || key.includes("\\") || key.split("/").length !== 2) {
    return NextResponse.json({ error: "Invalid file key" }, { status: 400 });
  }
  const storedPath = `/api/uploads?key=${encodeURIComponent(key)}`;
  const attachment = await prisma.attachment.findFirst({
    where: { fileUrl: { endsWith: storedPath } },
    orderBy: { messageId: { sort: "asc", nulls: "last" } },
    include: {
      issue: { select: ISSUE_SELECT },
      conversation: { include: { issue: true, application: true, participants: true } },
      message: { select: { issue: { select: ISSUE_SELECT }, conversation: { include: { issue: true, application: true, participants: true } } } },
    },
  });
  if (!attachment || !key.startsWith(`${attachment.uploaderId}/`)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  // An upload that never completed has no checksum; only its uploader may see it.
  if (attachment.status === "PENDING" && user?.id !== attachment.uploaderId) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const issue = attachment.message?.issue ?? attachment.issue;
  const conversation = attachment.message?.conversation ?? attachment.conversation;
  const allowed = conversation ? Boolean(user && canReadConversation(conversation, conversation.issue, conversation.application, user, conversation.participants.some((p) => p.userId === user.id))) : await canDownload(attachment, issue, user);
  if (!allowed) {
    if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    return NextResponse.json({ error: "You cannot access this attachment" }, { status: 403 });
  }

  const auditEvidenceView = async () => {
    if (attachment.purpose === "EVIDENCE" && user?.role === "ADMIN" && issue)
      await prisma.adminLog.create({ data: { adminId: user.id, action: "view_evidence", target: "issue", targetId: issue.id, details: { attachmentId: attachment.id } } });
    if (attachment.purpose === "CREDENTIAL" && user?.role === "ADMIN" && user.id !== attachment.uploaderId)
      await prisma.adminLog.create({ data: { adminId: user.id, action: "view_credential_file", target: "attachment", targetId: attachment.id, details: {} } });
  };
  const s3 = getS3Storage();
  const safeName = safeFileName(attachment.fileName).replace(/["\\]/g, "_");
  const inlineImage = attachment.purpose === "CHAT" && attachment.status === "ATTACHED" && Boolean(attachment.sha256) && INLINE_CHAT_IMAGES.includes(attachment.fileMime as never);
  const contentType = inlineImage ? attachment.fileMime : "application/octet-stream";
  const disposition = `${inlineImage ? "inline" : "attachment"}; filename="${safeName}"`;
  if (s3) {
    const downloadUrl = await getSignedUrl(
      s3.client,
      new GetObjectCommand({
        Bucket: s3.bucket,
        Key: key,
        ResponseContentType: contentType,
        ResponseContentDisposition: disposition,
        ResponseCacheControl: "private, no-store",
      }),
      { expiresIn: 60 },
    );
    await auditEvidenceView();
    return NextResponse.redirect(downloadUrl, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  if (process.env.NODE_ENV === "production")
    return NextResponse.json({ error: "S3 storage is not configured" }, { status: 503 });
  const localPath = localUploadPath(key);
  if (!localPath) return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
  const { destination } = localPath;
  try {
    const bytes = await readFile(destination);
    await auditEvidenceView();
    return new Response(bytes, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": disposition,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
}
