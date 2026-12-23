import crypto from "node:crypto";
import { keyBytes } from "./github/crypto";
import { gqlError } from "../graphql/errors";

function secretKey() {
  const key = keyBytes("CHAT_SECRET_KEY");
  if (!key) throw gqlError("Secret messages are not configured", "SECRET_UNAVAILABLE");
  return key;
}

export function sealSecret(text: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body].map((part) => typeof part === "string" ? part : part.toString("base64url")).join(".");
}

export function openSecret(sealed: string) {
  const [, iv = "", tag = "", body = ""] = sealed.split(".");
  const decipher = crypto.createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

export const visibleContent = (message: { type: string; content: string; isDeleted?: boolean }) => message.isDeleted || message.type === "SECRET" ? "" : message.content;
