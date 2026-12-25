import { createElement, Fragment, type ReactNode } from "react";
import { en, type MessageKey } from "./en";
import { viKeys } from "./vi-keys";
import { viMessages } from "./vi-messages";
import { viTexts } from "./vi-texts";

export type { MessageKey };
export type Language = "en" | "vi";
export type Vars = Record<string, string | number | null | undefined>;
export type RichParts = Record<string, ReactNode>;

export const LANGUAGE_COOKIE = "bloody-roar-language";
export const toLanguage = (value: string | undefined): Language => value === "vi" ? "vi" : "en";

export const vi: Record<string, string> = { ...viKeys, ...viTexts, ...viMessages };

const placeholder = /\{(\w+)\}/g;
const fill = (text: string, vars?: Vars) => vars ? text.replace(placeholder, (match, name: string) => name in vars ? String(vars[name] ?? "") : match) : text;

const patterns = Object.entries(viMessages).filter(([text]) => text.includes("{")).map(([text, translation]) => ({
  names: Array.from(text.matchAll(placeholder), (match) => match[1]!),
  matcher: new RegExp(`^${text.split(/(\{\w+\})/).map((part) => part === "{n}" ? "(\\d+)" : /^\{\w+\}$/.test(part) ? "([\\s\\S]*)" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("")}$`),
  translation,
}));

export function translate(language: Language, text: string, vars?: Vars): string {
  if (language === "en") return fill(Object.hasOwn(en, text) ? en[text as MessageKey] : text, vars);
  if (Object.hasOwn(vi, text)) return fill(vi[text]!, vars);
  for (const { names, matcher, translation } of patterns) {
    const match = matcher.exec(text);
    if (match) return fill(translation, Object.fromEntries(names.map((name, index) => [name, match[index + 1]])));
  }
  return fill(text, vars);
}

export function richText(text: string, parts: RichParts = {}): ReactNode {
  return text.split(/(\*\*.+?\*\*|`.+?`|\{\w+\})/).map((part, index) => {
    if (part.startsWith("**")) return createElement("b", { key: index, style: { color: "var(--ink)" } }, part.slice(2, -2));
    if (part.startsWith("`")) return createElement("code", { key: index }, part.slice(1, -1));
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return createElement(Fragment, { key: index }, name ? parts[name] : part);
  });
}
