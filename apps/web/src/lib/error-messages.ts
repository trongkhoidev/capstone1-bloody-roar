import { GraphQLRequestError } from "@/lib/graphql-client";

const MESSAGES: Record<string, string> = {
  UNAUTHORIZED: "Your session has ended. Connect your wallet again.",
  FORBIDDEN: "You don't have permission to do this.",
  NOT_FOUND: "This item no longer exists. Refresh the page.",
  ACCOUNT_SUSPENDED: "This account is suspended and cannot do this.",
  RATE_LIMITED: "Too many attempts. Wait a moment and try again.",
  ADMIN_NOT_ALLOWED: "Admin accounts cannot apply to bounties.",
  SELF_APPLICATION: "You cannot apply to your own bounty.",
  ALREADY_APPLIED: "You already applied to this bounty.",
  APPLICATION_NOT_REJECTABLE: "Only pending applications can be declined.",
  APPLICATION_NOT_WITHDRAWABLE: "The client is funding this application, so it can't be withdrawn now.",
  ISSUE_NOT_OPEN: "Another developer was just selected for this bounty.",
  ISSUE_ALREADY_RESERVED: "This bounty is already waiting for a deposit to another developer.",
  ISSUE_NOT_EDITABLE: "A developer is already working on this bounty, so it can't be edited.",
  ISSUE_NOT_CANCELLABLE: "Only open bounties can be cancelled. A funded bounty ends through the escrow.",
  ISSUE_CLOSED: "This bounty is closed.",
  REUSE_NOT_ALLOWED: "Only the developer who fixed the earlier bounty can reuse that fix.",
  RESERVATION_NOT_FUNDABLE: "This reservation is no longer waiting for a deposit. Refresh the page.",
  RESERVATION_NOT_CANCELLABLE: "This reservation is no longer waiting for a deposit. Refresh the page.",
  INSUFFICIENT_BALANCE: "Your wallet doesn't hold enough tokens for this deposit.",
  INTENT_EXPIRED: "The signing request expired. Start again.",
  INTENT_EXPIRY_INVALID: "The signing request expired. Start again.",
  INTENT_NOT_SUBMITTABLE: "This transaction is no longer waiting for your signature. Refresh the page.",
  FUNDING_INTENT_INVALID: "The connected wallet is not the one that created this bounty.",
  INVALID_SIGNATURE: "The signature could not be verified. Try again with the same wallet.",
  NONCE_USED: "This request was already used. Start again.",
  TX_HASH_USED: "This transaction was already recorded.",
  ESCROW_PAUSED: "Payments are paused for maintenance. Try again later.",
  ESCROW_RPC_UNAVAILABLE: "The blockchain can't be reached right now. Try again in a minute.",
  ESCROW_NOT_CONFIGURED: "Payments are not available right now.",
  ESCROW_CHAIN_MISMATCH: "Payments are not available right now.",
  ESCROW_KEY_INVALID: "Payments are not available right now.",
  DEADLINE_NOT_REACHED: "This action is not available yet. Check the deadline shown on the bounty.",
  DEADLINE_PASSED: "The deadline for this action has passed.",
  DELIVERY_EXISTS: "Work was already delivered, so a refund is not possible. Review the work or open a dispute.",
  DELIVERY_CHANGED: "The developer sent newer work. Refresh and review it before releasing payment.",
  NO_DELIVERY: "A dispute can be opened only after work is delivered.",
  INVALID_PHASE: "This action is not available at the current stage of the escrow.",
  INVALID_BASIS_POINTS: "The split must be between 0% and 100%.",
  SETTLEMENT_PENDING: "A settlement proposal is already waiting for an answer.",
  NO_PENDING_SETTLEMENT: "There is no settlement proposal to answer.",
  NOTHING_TO_CLAIM: "There are no funds to claim.",
  REVIEW_WINDOW_CLOSED: "The review period has ended.",
  REVIEW_WINDOW_NOT_REACHED: "The review period has not ended yet.",
  SUBMISSION_NOT_DRAFT: "This draft was already sent. Refresh the page.",
  SUBMISSION_NOT_REVIEWABLE: "This work is no longer waiting for review. Refresh the page.",
  TESTS_NOT_PASSED: "Run the approved checks on this draft and make them pass first.",
  NO_PATCH_FILE: "Attach a .patch or .diff file with your work.",
  INVALID_PULL_REQUEST_URL: "Enter a valid GitHub pull request link.",
  PULL_REQUEST_REPOSITORY_MISMATCH: "The pull request must be in this bounty's repository.",
  TOO_MANY_ATTACHMENTS: "You can attach up to 4 images.",
  INVALID_ATTACHMENT: "Finish uploading the file first.",
};

const WALLET_REJECTED = /user (rejected|denied|cancel)|rejected the request|request rejected/i;
const RAW_CHAIN_ERROR = /execution reverted|revert|Request Arguments|Details:|Version:|0x[0-9a-f]{40}/i;

export function errorMessage(reason: unknown, fallback: string) {
  if (reason instanceof GraphQLRequestError) {
    const mapped = reason.code ? MESSAGES[reason.code] : undefined;
    if (mapped) return mapped;
    if (!reason.code || reason.code === "INTERNAL_SERVER_ERROR") return fallback;
    if (reason.code === "BAD_USER_INPUT" && reason.message === "Invalid input") {
      const fields = (reason.details as { fieldErrors?: Record<string, string[] | undefined> } | undefined)?.fieldErrors;
      return Object.values(fields ?? {}).flat().find(Boolean) ?? fallback;
    }
  }
  if (!(reason instanceof Error)) return fallback;
  if (WALLET_REJECTED.test(reason.message)) return "You cancelled the request in your wallet.";
  return RAW_CHAIN_ERROR.test(reason.message) || reason.message.length > 200 ? fallback : reason.message;
}
