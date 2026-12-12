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

  // Notifications
  "notification:new": (data: NotificationPayload) => void;

  // Escrow
  "escrow:status": (data: EscrowStatusPayload) => void;
};

export type ClientToServerEvents = {
  "conversation:join": (conversationId: string, callback: (err?: string) => void) => void;
  "conversation:leave": (conversationId: string, callback?: (err?: string) => void) => void;
  // Chat
  "message:send": (data: SendMessagePayload, callback: (err?: string) => void) => void;

  // Room management
  "task:join": (issueId: string, callback: (err?: string) => void) => void;
  "task:leave": (issueId: string, callback: (err?: string) => void) => void;
};

export interface ChatMessagePayload {
  conversationId?: string;
  id: string;
  content: string;
  type: "TEXT" | "FILE" | "SYSTEM";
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
  agreementProposedById?: string;
  agreementConfirmedById?: string;
  replyToId?: string;
  createdAt: string;
}

export interface SendMessagePayload {
  conversationId?: string;
  content: string;
  type: "TEXT" | "FILE";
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
