// Single source for task status wording and colour; cards, detail, filters and dashboard all read it.
export type IssueStatusKey = "OPEN" | "AWAITING_FUNDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "DISPUTED";

export const ISSUE_STATUS: Record<IssueStatusKey, { label: string; badge: string; variant: "success" | "warning" | "danger" | "secondary" }> = {
  OPEN: { label: "Open", badge: "b-open", variant: "success" },
  AWAITING_FUNDING: { label: "Awaiting funding", badge: "b-attn", variant: "warning" },
  IN_PROGRESS: { label: "In progress", badge: "b-prog", variant: "warning" },
  COMPLETED: { label: "Completed", badge: "b-info", variant: "secondary" },
  CANCELLED: { label: "Cancelled", badge: "b-mut", variant: "secondary" },
  DISPUTED: { label: "Disputed", badge: "b-bad", variant: "danger" },
};

export const CATEGORY_LABELS: Record<string, string> = {
  BUG_FIX: "Bug fix", FEATURE: "Feature", SMART_CONTRACT: "Smart contract", AUDIT: "Security & audit",
  UI_UX: "Frontend & design", DATA_SCIENCE: "AI & data", DEVOPS: "DevOps", DOCUMENTATION: "Documentation", OTHER: "Other",
};

export const issueStatus = (status: string) =>
  ISSUE_STATUS[status as IssueStatusKey] ?? { label: status.replaceAll("_", " ").toLowerCase(), badge: "b-mut", variant: "secondary" as const };

export const APPLICATION_STATUS: Record<string, { label: string; badge: string }> = {
  PENDING: { label: "Pending", badge: "b-prog" },
  ACCEPTED: { label: "Accepted", badge: "b-open" },
  REJECTED: { label: "Not selected", badge: "b-mut" },
  WITHDRAWN: { label: "Withdrawn", badge: "b-mut" },
};
