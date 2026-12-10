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
  regenerate: boolean;
  /** 资源选择器:限定检索范围的文档 id(空 = 全库检索) */
  doc_ids?: string[] | null;
  /** 模式菜单:agent kind(chat=标准对话, research=深度研究) */
  agent?: string;
}

/** Composer 模式菜单选项(GET .../chat/meta) */
export interface AgentModeInfo {
  id: string;
  label?: string | null;
}

/** GET .../chat/meta:composer 工具菜单数据源 */
export interface ChatMeta {
  model: string;
  modes: AgentModeInfo[];
  skills: string[];
  connectors: string[];
}

/** PATCH .../messages/{mid} 请求体（编辑后触发重新生成） */
export interface EditMessageRequest {
  content: string;
}

/** GET .../chat/suggestions 响应（开局问题建议） */
export interface SuggestionList {
  items: string[];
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

/** 任务状态（lore.api.contracts.tasks.TaskStatus） */
export type TaskStatus = "todo" | "doing" | "done";

/** POST .../tasks 请求体 */
export interface TaskCreate {
  title: string;
  status: TaskStatus;
  note: string | null;
  due_date: string | null;
  color: string | null;
}

/** PATCH .../tasks/{tid} 请求体（全可选；NOT NULL 列不收 null，可空列可传 null 清空） */
export interface TaskUpdate {
  title?: string;
  status?: TaskStatus;
  note?: string | null;
  due_date?: string | null;
  color?: string | null;
  archived?: boolean;
  position?: number;
}

/** 单条任务（due_date 为 "YYYY-MM-DD" 字符串） */
export interface TaskInfo {
  id: string;
  title: string;
  note: string | null;
  status: string;
  due_date: string | null;
  color: string | null;
  archived: boolean;
  position: number;
  created_at: string;
}

/** GET .../tasks 响应 */
export interface TaskList {
  items: TaskInfo[];
}

/** POST .../calendar/events 请求体（start_at/end_at 为 ISO datetime 字符串） */
export interface CalendarEventCreate {
  title: string;
  all_day: boolean;
  start_at: string;
  end_at: string | null;
  notes: string | null;
  color: string | null;
}

/** PATCH .../calendar/events/{eid} 请求体（全可选；NOT NULL 列不收 null） */
export interface CalendarEventUpdate {
  title?: string;
  notes?: string | null;
  color?: string | null;
  all_day?: boolean;
  start_at?: string;
  end_at?: string | null;
}

/** 单条日程事件 */
export interface CalendarEventInfo {
  id: string;
  title: string;
  notes: string | null;
  color: string | null;
  all_day: boolean;
  start_at: string;
  end_at: string | null;
  created_at: string;
}

/** GET .../calendar/events 响应 */
export interface CalendarEventList {
  items: CalendarEventInfo[];
}

/** POST .../notebooks 请求体 */
export interface NotebookCreate {
  name: string;
  color: string | null;
}

/** PATCH .../notebooks/{nid} 请求体（全可选） */
export interface NotebookUpdate {
  name?: string;
  color?: string | null;
}

/** 单个笔记本 */
export interface NotebookInfo {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
}

/** GET .../notebooks 响应 */
export interface NotebookList {
  items: NotebookInfo[];
}

/** POST .../notebooks/{nid}/records 请求体 */
export interface RecordCreate {
  content: string;
  summary: string | null;
  kind: string;
  conversation_id: string | null;
  message_id: string | null;
}

/** 单条收藏记录（回链会话/消息，缺源时为 null） */
export interface NotebookRecordInfo {
  id: string;
  kind: string;
  content: string;
  summary: string | null;
  conversation_id: string | null;
  message_id: string | null;
  created_at: string;
}

/** GET .../notebooks/{nid}/records 响应 */
export interface NotebookRecordList {
  items: NotebookRecordInfo[];
}

/** POST .../practice/generate 请求体 */
export interface GenerateRequest {
  doc_id: string;
  count: number;
}

/** 单道题目（options 服务侧解析，失败/NULL 为 null；next_due 为 ISO datetime 或 null） */
export interface QuestionInfo {
  id: string;
  doc_id: string | null;
  question: string;
  options: string[] | null;
  answer: string;
  explanation: string | null;
  kind: string;
  interval_days: number;
  next_due: string | null;
  created_at: string;
}

/** GET .../practice/questions 响应 */
export interface QuestionList {
  items: QuestionInfo[];
}

/** POST .../practice/questions/{qid}/attempts 请求体 */
export interface AttemptCreate {
  grade: "again" | "hard" | "good" | "easy";
}

/** 单次作答记录 */
export interface AttemptInfo {
  id: string;
  question_id: string;
  grade: string;
  created_at: string;
}

/** GET .../practice/summary 响应 */
export interface PracticeSummary {
  total: number;
  due: number;
  mistakes: number;
  /** 最新一次作答为「再来」的题 id(错题列表过滤用) */
  mistake_ids: string[];
}
