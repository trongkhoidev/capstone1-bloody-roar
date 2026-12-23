export interface ChatIssueState {
  clientId: string;
  developerId: string | null;
  status: string;
}

export interface ChatActor {
  id: string;
  role: string;
}

// Chat stays open through a dispute; after the task ends it becomes read-only history.
const READABLE_WORK_STATES = new Set(["AWAITING_FUNDING", "IN_PROGRESS", "DISPUTED", "COMPLETED", "CANCELLED"]);
const WRITABLE_WORK_STATES = new Set(["AWAITING_FUNDING", "IN_PROGRESS", "DISPUTED"]);

export function canReadIssueChat(issue: ChatIssueState, actor: ChatActor): boolean {
  if (actor.role === "ADMIN") return issue.status === "DISPUTED";
  if (!issue.developerId || !READABLE_WORK_STATES.has(issue.status)) return false;
  return issue.clientId === actor.id || issue.developerId === actor.id;
}

export function canWriteIssueChat(issue: ChatIssueState, actor: ChatActor): boolean {
  if (actor.role === "ADMIN" || !WRITABLE_WORK_STATES.has(issue.status) || !issue.developerId) return false;
  return issue.clientId === actor.id || issue.developerId === actor.id;
}

type ConversationState = { kind: string; participants?: Array<{ userId: string; role: string }> };
function workIssue(conv: ConversationState, issue: ChatIssueState): ChatIssueState {
  return issue.status === "AWAITING_FUNDING" && !issue.developerId ? { ...issue, developerId: conv.participants?.find((p) => p.role === "DEVELOPER")?.userId ?? null } : issue;
}
type ApplicationState = { status: string; developerId: string };
export function canReadConversation(conv: ConversationState, issue: ChatIssueState, application: ApplicationState | null, actor: ChatActor, isParticipant: boolean): boolean {
  if (conv.kind === "ISSUE_WORK") return (isParticipant || actor.role === "ADMIN") && (canReadIssueChat(workIssue(conv, issue), actor) ||
    (isParticipant && issue.clientId === actor.id && READABLE_WORK_STATES.has(issue.status) && !conv.participants?.some((p) => p.role === "DEVELOPER")));
  return conv.kind === "APPLICATION" && isParticipant && Boolean(application && (issue.clientId === actor.id || application.developerId === actor.id));
}
export function canWriteConversation(conv: ConversationState, issue: ChatIssueState, application: ApplicationState | null, actor: ChatActor, isParticipant: boolean): boolean {
  if (actor.role === "ADMIN" || !canReadConversation(conv, issue, application, actor, isParticipant)) return false;
  return conv.kind === "ISSUE_WORK" ? canWriteIssueChat(workIssue(conv, issue), actor) && (conv.participants?.some((p) => p.role === "DEVELOPER") ?? true) : issue.status === "OPEN" && application?.status === "PENDING";
}

type ReadOnlyState = { kind: "ISSUE_WORK" | "APPLICATION"; issueStatus: string; applicationStatus?: string | null; isAdmin?: boolean };
export function chatReadOnlyReason({ kind, issueStatus, applicationStatus, isAdmin }: ReadOnlyState): string {
  if (kind === "APPLICATION") {
    if (applicationStatus === "REJECTED") return "The client declined this application, so this conversation is closed.";
    if (applicationStatus === "WITHDRAWN") return "This application was withdrawn, so this conversation is closed.";
    if (issueStatus === "CANCELLED") return "The client cancelled this bounty, so this conversation is closed.";
    if (issueStatus !== "OPEN") return "A developer was selected, so applications are closed. The work continues in the bounty room.";
  }
  if (issueStatus === "COMPLETED") return "Read-only now. The bounty is complete, or a dispute is under review.";
  if (issueStatus === "CANCELLED") return "Read-only now. This bounty was cancelled, and the room is kept as a record.";
  if (isAdmin) return "Admins can read this room during a dispute but cannot post.";
  return "You can read this room but cannot post in it.";
}
