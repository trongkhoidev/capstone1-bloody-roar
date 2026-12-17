// packages/shared/src/constants/index.ts
// Shared constants across the monorepo

// =============================================================================
// PLATFORM
// =============================================================================

export const PLATFORM_NAME = "Bloody-Roar";
export const PLATFORM_FEE_BPS = 1_000; // 10%, client trả thêm trên bounty, khớp contract
export const REUSE_PRICE_BPS = 5_000;
export const REQUEST_CHANGES_NO_CHAIN_MARGIN_MS = 3_600_000;

// =============================================================================
// ESCROW
// =============================================================================

export const ESCROW_REVIEW_DAYS = 7;
export const DISPUTE_EVIDENCE_RESPONSE_HOURS = 72;
export const DISPUTE_CHALLENGE_DAYS = 7;
export const DISPUTE_FINAL_NOTICE_HOURS = 24;
export const ARBITER_STALL_DAYS = 30;
export const SUPPORTED_CHAIN_IDS = {
  BASE_SEPOLIA: 84532,
  LOCALHOST: 31337,
  // mainnet (1/8453) sẽ thêm khi lên production
} as const;

// The client stays on Base Sepolia until frontend chain selection is implemented.
export const ACTIVE_CHAIN_ID = typeof (globalThis as { window?: unknown }).window === "undefined"
  ? Number(process.env.CHAIN_ID || SUPPORTED_CHAIN_IDS.BASE_SEPOLIA)
  : SUPPORTED_CHAIN_IDS.BASE_SEPOLIA;

// =============================================================================
// ISSUE / BOUNTY
// =============================================================================

export const ISSUE_CATEGORIES = [
  "BUG_FIX",
  "FEATURE",
  "SMART_CONTRACT",
  "AUDIT",
  "UI_UX",
  "DATA_SCIENCE",
  "DEVOPS",
  "DOCUMENTATION",
  "OTHER",
] as const;

export const ISSUE_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "DISPUTED",
] as const;

export const ISSUE_SORT_BY = [
  "CREATED_AT",
  "BOUNTY_AMOUNT",
  "VIEW_COUNT",
  "DEADLINE",
] as const;

export const ISSUE_DIFFICULTY = ["Easy", "Medium", "Hard", "Expert"] as const;

export const BOUNTY_MIN_AMOUNT = 0.5; // Minimum 0.5 USDC
export const BOUNTY_MAX_AMOUNT = 100_000; // Maximum 100,000 USDT

// =============================================================================
// PAGINATION
// =============================================================================

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// =============================================================================
// FILE UPLOAD
// =============================================================================

export const MAX_FILE_SIZE_MB = 50;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
export const LARGE_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
export const maxUploadBytes = (purpose: string, fileName: string) =>
  (purpose === "DELIVERY" || purpose === "EVIDENCE") && !/\.(patch|diff)$/i.test(fileName) ? LARGE_UPLOAD_MAX_BYTES : MAX_FILE_SIZE_BYTES;
export const ALLOWED_FILE_TYPES = [
  // Images
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  // Documents
  "application/pdf",
  "text/plain",
  "text/x-diff",
  "text/x-patch",
  "text/markdown",
  // Archives
  "application/zip",
  "application/x-tar",
  "application/gzip",
  // Code
  "text/javascript",
  "text/typescript",
  "application/json",
  "text/html",
  "text/css",
] as const;

export const CHAT_FILE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/x-diff",
  "text/x-patch",
  "application/json",
] as const;
export const CHAT_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

// =============================================================================
// AI GUARD
// =============================================================================

export const AI_GUARD_MASK = "[REDACTED]";

// =============================================================================
// SKILLS / TECH TAGS
// =============================================================================

export const TECH_SKILLS = [
  // Frontend
  "React", "Next.js", "Vue.js", "Angular", "Svelte",
  "TypeScript", "JavaScript", "HTML/CSS", "Tailwind CSS",
  "Framer Motion", "Three.js", "WebGL",

  // Backend
  "Node.js", "Python", "Go", "Rust", "Java", "C#",
  "GraphQL", "REST API", "tRPC", "gRPC",
  "PostgreSQL", "MySQL", "MongoDB", "Redis",
  "Prisma", "TypeORM", "SQLAlchemy",

  // Web3 / Blockchain
  "Solidity", "Vyper", "Hardhat", "Foundry", "Truffle",
  "Ethers.js", "Viem", "Web3.js", "Thirdweb SDK",
  "OpenZeppelin", "EIP-712", "ERC-20", "ERC-721",
  "IPFS", "Chainlink", "The Graph",

  // DevOps
  "Docker", "Kubernetes", "AWS", "GCP", "Azure",
  "GitHub Actions", "CI/CD", "Terraform", "Nginx",

  // AI / Data
  "Python ML", "TensorFlow", "PyTorch", "LangChain",
  "OpenAI API", "Vercel AI SDK",

  // Mobile
  "React Native", "Flutter", "Swift", "Kotlin",

  // Testing
  "Vitest", "Jest", "Playwright", "Cypress", "Hardhat Testing",
] as const;

// =============================================================================
// TIME AND BASIS POINTS (shared by web, worker and escrow code)
// =============================================================================

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
// Same spans in seconds, for contract deadlines and fold arithmetic.
export const HOUR_SECONDS = 3_600;
export const DAY_SECONDS = 86_400;
export const MAX_BPS = 10_000;
