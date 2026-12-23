import { sourceUploadType } from "@bloody-roar/shared/source-upload";
export type UploadPurpose = "ISSUE_IMAGE" | "DELIVERY" | "EVIDENCE" | "AVATAR" | "COMMENT_IMAGE" | "SOURCE" | "CHAT" | "CREDENTIAL";

// Two-step upload: announce the file, send the bytes to the returned target, then confirm. Throws the server's message.
export function uploadType(file: File) {
  const inferred = /\.(patch|diff)$/i.test(file.name) ? "text/x-diff" : /\.zip$/i.test(file.name) ? "application/zip" : "";
  const generic = !file.type || file.type === "application/octet-stream" || file.type === "application/x-zip-compressed";
  return generic && inferred ? inferred : file.type || "application/octet-stream";
}

export async function uploadFile(file: File, purpose: UploadPurpose, issueId?: string, conversationId?: string): Promise<{ attachmentId: string; sha256: string; fileUrl: string }> {
  const fileType = purpose === "EVIDENCE" && /\.(log|txt)$/i.test(file.name) ? "text/plain" : purpose === "SOURCE" ? sourceUploadType(file.name) ?? "application/octet-stream" : uploadType(file);
  const start = await fetch("/api/uploads", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fileName: file.name, fileType, fileSize: file.size, purpose, ...(issueId ? { issueId } : {}), ...(conversationId ? { conversationId } : {}) }),
  });
  const announced = (await start.json().catch(() => ({}))) as { attachmentId?: string; uploadUrl?: string; fileUrl?: string; error?: string; code?: string };
  if (!start.ok || !announced.attachmentId || !announced.uploadUrl) throw Object.assign(new Error(announced.error ?? "Could not start the upload."), { code: announced.code });

  const sent = await fetch(announced.uploadUrl, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": fileType },
    body: file,
  });
  if (!sent.ok) throw new Error((await sent.json().catch(() => ({})) as { error?: string }).error ?? "Could not send the file.");

  const done = await fetch("/api/uploads/complete", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ attachmentId: announced.attachmentId }),
  });
  const confirmed = (await done.json().catch(() => ({}))) as { sha256?: string; error?: string; code?: string };
  if (!done.ok || !confirmed.sha256) throw Object.assign(new Error(confirmed.error ?? "Could not confirm the upload."), { code: confirmed.code });
  return { attachmentId: announced.attachmentId, sha256: confirmed.sha256, fileUrl: announced.fileUrl ?? "" };
}
