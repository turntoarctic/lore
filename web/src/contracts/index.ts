/** API contracts: 类型与后端 lore.api.contracts 一一对应；SSE 事件契约与 lore/core/stream.py 一致。 */

/** 单条 RAG 引用来源 */
export interface Citation {
  doc_id: string;
  filename: string;
  score: number;
  snippet: string;
}

/** 文档列表项 */
export interface DocumentInfo {
  id: string;
  filename: string;
  chunk_count: number;
  created_at: string;
}

/** POST /api/chat 请求体 */
export interface ChatRequest {
  message: string;
  conversation_id: string | null;
  use_rag: boolean;
}

/** POST /api/research 请求体 */
export interface ResearchRequest {
  question: string;
}

/** POST /api/documents 上传结果 */
export interface UploadResult {
  id: string;
  filename: string;
  chunk_count: number;
}

/** GET /api/documents 响应 */
export interface DocumentList {
  items: DocumentInfo[];
}

/** 历史会话条目(GET /api/workspaces/{wid}/conversations) */
export interface ConversationInfo {
  id: string;
  /** 首条用户消息截断;None 时回退显示时间 */
  title: string | null;
  created_at: string;
}

/** 历史会话列表响应 */
export interface ConversationList {
  items: ConversationInfo[];
}

/** 单条历史消息(GET .../conversations/{cid}/messages) */
export interface MessageInfo {
  id: string;
  role: string;
  content: string;
  created_at: string;
}

/** 历史消息列表响应 */
export interface MessageList {
  items: MessageInfo[];
}

/** POST /api/auth/login 请求体（注册接口同形，但暂未开放） */
export interface LoginRequest {
  username: string;
  password: string;
}

/** 已登录用户（login 响应内嵌 / GET /api/auth/me） */
export interface AuthUser {
  id: string;
  username: string;
}

/** POST /api/auth/login 响应 */
export interface LoginResponse {
  token: string;
  user: AuthUser;
}

/** 工作区信息（GET/POST /api/workspaces） */
export interface WorkspaceInfo {
  id: string;
  name: string;
  /** null = 内置默认区(共享兜底) */
  user_id: string | null;
  is_default: boolean;
  created_at: string;
}

/** POST /api/workspaces 请求体 */
export interface CreateWorkspaceRequest {
  name: string;
}

/** GET /api/workspaces 响应 */
export interface WorkspaceList {
  items: WorkspaceInfo[];
}

/** /api/chat 与 /api/research SSE 事件（data: <JSON>）的判别联合类型 */
export type ChatEvent =
  | { type: "token"; content: string }
  | { type: "tool_call"; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; name: string; content: string }
  | { type: "citations"; sources: Citation[] }
  | { type: "done"; conversation_id?: string; message_id: string }
  | { type: "error"; detail: string };

/** chatStream 的回调集合，按事件类型分发 */
export interface ChatStreamHandlers {
  onToken?: (content: string) => void;
  onToolCall?: (name: string, args: Record<string, unknown>) => void;
  onToolResult?: (name: string, content: string) => void;
  onCitations?: (sources: Citation[]) => void;
  onDone?: (conversationId: string | undefined, messageId: string) => void;
  onError?: (detail: string) => void;
}
