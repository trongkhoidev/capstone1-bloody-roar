// packages/shared/src/types/index.ts
// Shared TypeScript types across the monorepo (FE + BE)

// =============================================================================
// PAGINATION
// =============================================================================

export interface PaginationArgs {
  first?: number;
  after?: string; // cursor
  last?: number;
  before?: string;
}

export interface PageInfo {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  startCursor?: string;
  endCursor?: string;
}

export interface Connection<T> {
  edges: Array<Edge<T>>;
  pageInfo: PageInfo;
  totalCount: number;
}

export interface Edge<T> {
  node: T;
  cursor: string;
}

// =============================================================================
// API RESPONSES
// =============================================================================

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// =============================================================================
// SOCKET.IO EVENTS
// =============================================================================

export type ServerToClientEvents = {
  "inbox:update": (data: { conversationId: string; lastMessageAt: string; unreadDelta: number }) => void;
  // Chat
  "message:new": (data: ChatMessagePayload) => void;
  "message:modified": (data: ChatMessagePayload) => void; // AI Guard modified
  "conversation:changed": () => void;
  "conversation:cleared": (data: { conversationId: string; clearedAt: string }) => void;

  // Notifications
  "notification:new": (data: NotificationPayload) => void;

  // Escrow
  "escrow:status": (data: EscrowStatusPayload) => void;

  // Voice call
  "call:incoming": (data: { conversationId: string; callerName: string; callId: string }) => void;
  "call:accepted": (data: { conversationId: string }) => void;
  "call:signal": (data: { conversationId: string; signal: CallSignal }) => void;
  "call:ended": (data: { conversationId: string; callId: string; reason?: "declined" | "no-answer" }) => void;
};

export type ClientToServerEvents = {
  "conversation:join": (conversationId: string, callback: (err?: string) => void) => void;
  "conversation:leave": (conversationId: string, callback?: (err?: string) => void) => void;
  // Chat
  "message:send": (data: SendMessagePayload, callback: (err?: string) => void) => void;

  // Room management
  "task:join": (issueId: string, callback: (err?: string) => void) => void;
  "task:leave": (issueId: string, callback: (err?: string) => void) => void;

  // Voice call
  "call:invite": (conversationId: string, callback?: (err?: string) => void) => void;
  "call:accept": (conversationId: string, callId: string, callback?: (err?: string) => void) => void;
  "call:decline": (conversationId: string, callback?: (err?: string) => void) => void;
  "call:end": (conversationId: string, callback?: (err?: string) => void) => void;
  "call:connected": (conversationId: string, callback?: (err?: string) => void) => void;
  "call:signal": (conversationId: string, signal: CallSignal, callback?: (err?: string) => void) => void;
};

export interface CallSignal {
  description?: { type: "offer" | "answer" | "pranswer" | "rollback"; sdp?: string };
  candidate?: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null };
}

export interface ChatMessagePayload {
  conversationId?: string;
  id: string;
  content: string;
  type: "TEXT" | "FILE" | "SYSTEM" | "SECRET";
  senderId: string;
  senderName?: string;
  senderAvatar?: string;
  issueId: string;
  wasModified: boolean;
  attachmentId?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  pinnedById?: string;
  isDeleted?: boolean;
  editedAt?: string;
  replyToId?: string;
  replyQuote?: { senderId: string; senderName: string | null; content: string; type: string; isDeleted: boolean };
  createdAt: string;
}

export interface SendMessagePayload {
  conversationId?: string;
  content: string;
  type: "TEXT" | "FILE" | "SECRET";
  issueId: string;
  clientMessageId?: string;
  replyToId?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
}

export interface NotificationPayload {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  createdAt: string;
}

export interface EscrowStatusPayload {
  issueId: string;
  status: string;
  txHash?: string;
}

// =============================================================================
// UPLOAD
// =============================================================================

export interface PresignedUrlResponse {
  uploadUrl: string;
  fileUrl: string;
  key: string;
  expiresAt: number;
}
