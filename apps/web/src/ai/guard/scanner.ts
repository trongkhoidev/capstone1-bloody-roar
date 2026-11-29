import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";

const SENSITIVE_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  // A 32-byte hex after a hash/tx label is a public identifier, not a key.
  { name: "evm-private-key", pattern: /(?<!\b(?:\w*hash|tx|transaction)\w*[\s:="'(]{0,6})\b0x[a-fA-F0-9]{64}\b/gi },
  { name: "openai-key", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "groq-key", pattern: /\bgsk_[A-Za-z0-9]{20,}\b/g },
  { name: "github-classic-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: "github-fine-grained-token", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: "aws-access-key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: "stripe-secret", pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "npm-token", pattern: /\bnpm_[A-Za-z0-9]{30,}\b/g },
  { name: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: "private-key-block", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]{20,}?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { name: "database-url", pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s:@/]+:[^\s@/]+@[^\s]+/gi },
  { name: "bearer-token", pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/gi },
  { name: "email", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { name: "vietnamese-phone", pattern: /(?<!\d)(?:\+?84|0)(?:3|5|7|8|9)\d{8}(?!\d)/g },
  { name: "us-phone", pattern: /(?<!\d)(?:\+?1[ .-]?)?\(?[2-9]\d{2}\)?[ .-][2-9]\d{2}[ .-]\d{4}(?!\d)/g },
  { name: "credential-assignment", pattern: /\b(?:password|passwd|secret|api[_ -]?key)\s*[:=]\s*["']?[^\s"']{8,}/gi },
  { name: "aws-secret-assignment", pattern: /\baws_secret_access_key\s*[:=]\s*["']?[^\s"']{20,}/gi },
  { name: "private-key-env", pattern: /\b(?:PRIVATE_KEY|DEPLOYER_PRIVATE_KEY)\s*[:=]\s*0x[a-fA-F0-9]{64}\b/gi },
];

export interface GuardResult {
  content: string;
  wasModified: boolean;
  matches: string[];
}

const BIP39_WORDS = new Set<string>(wordlist);
const MAX_SEED_PHRASE_CHECKS = 1_000;

// A run of 12-24 BIP-39 words only counts when its checksum is valid, so ordinary prose is not masked.
function maskSeedPhrases(content: string): { content: string; matched: boolean } {
  const tokens = /[A-Za-z]+/g;
  const followingWord = /\s+([A-Za-z]+)/y;
  const spans: Array<[number, number]> = [];
  let checks = 0;

  let first: RegExpExecArray | null;
  while ((first = tokens.exec(content))) {
    const word = first[0].toLowerCase();
    if (!BIP39_WORDS.has(word)) continue;

    const candidate = [word];
    followingWord.lastIndex = tokens.lastIndex;
    for (let length = 2; length <= 24; length++) {
      const next = followingWord.exec(content)?.[1]?.toLowerCase();
      if (!next || !BIP39_WORDS.has(next)) break;
      candidate.push(next);

      if (length < 12 || length % 3 !== 0) continue;
      if (checks++ >= MAX_SEED_PHRASE_CHECKS) {
        spans.push([first.index, content.length]);
        tokens.lastIndex = content.length;
        break;
      }
      if (!validateMnemonic(candidate.join(" "), wordlist)) continue;
      spans.push([first.index, followingWord.lastIndex]);
      tokens.lastIndex = followingWord.lastIndex;
      break;
    }
  }

  let masked = "", cursor = 0;
  for (const [start, end] of spans) {
    masked += content.slice(cursor, start) + "[REDACTED]";
    cursor = end;
  }
  return { content: masked + content.slice(cursor), matched: spans.length > 0 };
}

export function scanAndMask(content: string): GuardResult {
  const seed = maskSeedPhrases(content);
  let maskedContent = seed.content;
  const matches: string[] = seed.matched ? ["seed-phrase"] : [];

  for (const { name, pattern } of SENSITIVE_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(maskedContent)) {
      matches.push(name);
      pattern.lastIndex = 0;
      maskedContent = maskedContent.replace(pattern, "[REDACTED]");
    }
  }

  return { content: maskedContent, wasModified: maskedContent !== content, matches };
}

export const AI_GUARD_RULE_COUNT = SENSITIVE_PATTERNS.length + 1; // + BIP-39 seed phrase check
