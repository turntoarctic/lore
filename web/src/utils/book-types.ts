import type { LearningOrigin } from "@/utils/learning-library";
// 与后端 deeptutor.book.models 对应的类型定义。
// 在载荷与块类型相关的地方保持宽松（Record<string, unknown>），
// 这样就不必让两边始终保持严格同步。

export type BookStatus =
  | "draft"
  | "spine_ready"
  | "compiling"
  // 在多次供应商失败（配额、密钥、服务中断）后编译自行停止。
  // 目前已生成的所有内容完好无损，`resume` 可以继续。
  | "paused"
  | "ready"
  | "error"
  | "archived";

/** 读者希望每章的正文篇幅。用于缩放模板的字数。 */
export type BookDepth = "brief" | "standard" | "deep";

export type PageStatus =
  | "pending"
  | "planning"
  | "generating"
  | "ready"
  | "partial"
  | "error";

export type BlockStatus =
  | "pending"
  | "generating"
  | "ready"
  | "error"
  | "hidden";

export type BlockType =
  | "text"
  | "callout"
  | "quiz"
  | "user_note"
  | "figure"
  | "interactive"
  | "animation"
  | "code"
  | "timeline"
  | "flash_cards"
  | "deep_dive"
  | "section"
  | "concept_graph";

export type ContentType =
  | "theory"
  | "derivation"
  | "history"
  | "practice"
  | "concept"
  | "overview";

export interface ConceptNode {
  id: string;
  label: string;
  chapter_id: string;
  description: string;
  weight: number;
}

export interface ConceptEdge {
  src: string;
  dst: string;
  relation: "depends_on" | "extends" | "related" | string;
  rationale: string;
}

export interface ConceptGraph {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

export interface SourceAnchor {
  kind: string;
  ref: string;
  snippet: string;
}

export interface Block {
  id: string;
  type: BlockType;
  status: BlockStatus;
  title: string;
  params: Record<string, unknown>;
  payload: Record<string, unknown>;
  source_anchors: SourceAnchor[];
  metadata: Record<string, unknown>;
  error: string;
  created_at: number;
  updated_at: number;
}

export interface Page {
  id: string;
  book_id: string;
  chapter_id: string;
  title: string;
  learning_objectives: string[];
  content_type: ContentType;
  status: PageStatus;
  order: number;
  /** 当页面通过摘要方式获取（`include_blocks=false`）时为空。 */
  blocks: Block[];
  /** 摘要中携带该字段，让调用方无需载荷即可展示数量。 */
  block_count?: number;
  links: Array<{ target_page_id: string; relation: string; label: string }>;
  parent_page_id: string;
  error: string;
  created_at: number;
  updated_at: number;
}

export interface Chapter {
  id: string;
  title: string;
  learning_objectives: string[];
  content_type: ContentType;
  source_anchors: SourceAnchor[];
  prerequisites: string[];
  page_ids: string[];
  summary: string;
  order: number;
  /** 引擎注入的概览章节——并非用户编写。 */
  auto_overview?: boolean;
  /** 由深挖生成；存在于书籍章节结构之外。 */
  deep_dive?: boolean;
}

export interface Spine {
  book_id: string;
  chapters: Chapter[];
  version: number;
  updated_at: number;
  concept_graph?: ConceptGraph;
  exploration_summary?: string;
}

export interface BookProposal {
  title: string;
  description: string;
  scope: string;
  target_level: string;
  estimated_chapters: number;
  rationale: string;
}

/** 读者的阅读进度。由列表端点附加。 */
export interface ReadingSummary {
  current_page_id: string;
  visited_pages: number;
  total_pages: number;
  percent: number;
}

export interface SourceQuality {
  status: "ready" | "warning" | "failed";
  requested_kbs: string[];
  covered_kbs: string[];
  missing_kbs: string[];
  coverage: Record<string, number>;
  chunk_count: number;
  warnings: string[];
}

export interface GenerationOverview {
  status: BookStatus;
  can_resume: boolean;
  pause_reason: string;
  source_quality: SourceQuality | null;
  /** 后端当前有进程正在编译这本书。 */
  working?: boolean;
  /**
   * 存储的状态显示 `compiling`，但背后已没有 worker——正在写这本书的
   * 进程已经消失。与 `paused` 不同，后者是读者或失败熔断器主动请求的。
   */
  interrupted?: boolean;
  /**
   * 当前编译运行开始的 epoch 秒数，由引擎标记，保证每个观看者的时钟一致
   * 并能在重新加载后幸存。未开始任何运行时为 0。
   */
  started_at?: number;
}

export type GenerationTiming = Pick<GenerationOverview, "working" | "interrupted" | "started_at">;

export interface GenerationSummary extends GenerationOverview {
  book_id: string;
  pages: Record<string, number> & { total: number };
  failed_blocks: number;
  /** 需要读者处理的章节：已失败的，加上欠置但被放弃的。 */
  retryable_pages: number;
  /** 仍欠工作的章节。只有在没有任何东西在运行时才是问题。 */
  queued_pages?: number;
  failed_pages?: number;
  failure_categories: Record<string, number>;
}

/**
 * 书籍创建时的一个非知识库来源，由引擎回显。
 *
 * 过去由笔记构建的书在所有界面上看起来都像没有来源：提案表单只知道
 * 知识库，会回退到"本书将依赖通用知识"（#2762）。
 */
export interface BookSourceSummary {
  kind?: string;
  label?: string;
  source_id?: string;
  /** 当来源被选中但在创建时无法读取时为 false。 */
  available?: boolean;
}

export interface Book extends LearningOrigin {
  id: string;
  revision: number;
  title: string;
  description: string;
  status: BookStatus;
  proposal: BookProposal | null;
  knowledge_bases: string[];
  /** 本书创建时使用的非知识库来源（笔记、聊天、文档）。 */
  sources?: BookSourceSummary[];
  language: string;
  depth?: BookDepth;
  page_count: number;
  chapter_count: number;
  created_at: number;
  updated_at: number;
  metadata: Record<string, unknown> & {
    page_chat_sessions?: Record<string, string>;
    /** 编译暂停的原因——与 `status: "paused"` 一同设置。 */
    pause_reason?: string;
    /** 是用户暂停的，还是供应商失败熔断器暂停的。 */
    pause_kind?: "user" | "provider";
  };
  /** 仅出现在列表响应中。 */
  reading?: ReadingSummary;
  /** 由书籍 API 附加的权限相关字段。 */
  source?: "own" | "shared";
  permission?: "none" | "read" | "edit";
  can_edit?: boolean;
  can_delete?: boolean;
  generation?: GenerationOverview;
}

export interface QuizAttempt {
  block_id: string;
  page_id: string;
  question_id: string;
  user_answer: string;
  /** 笔答已揭示但从未自评时为 `null`。 */
  is_correct: boolean | null;
  timestamp: number;
}

export type LearningCaptureStatus =
  | "captured"
  | "drafted"
  | "pending_confirmation"
  | "approved"
  | "delivered"
  | "imported"
  | "rejected";

export interface LearningCapture {
  id: string;
  book_id: string;
  page_id: string;
  block_id: string;
  capture_type: string;
  source_text: string;
  context_before: string;
  context_after: string;
  source_locator: string;
  book_title: string;
  chapter_title: string;
  user_note: string;
  content_hash: string;
  status: LearningCaptureStatus;
  version: number;
  rejected_reason: string;
  created_at: number;
  updated_at: number;
}

export interface Progress {
  book_id: string;
  current_page_id: string;
  visited_page_ids: string[];
  bookmarked_page_ids: string[];
  quiz_attempts: QuizAttempt[];
  weak_chapters: string[];
  score: number;
  updated_at: number;
}

export interface BookDetail {
  book: Book;
  spine: Spine | null;
  pages: Page[];
  progress: Progress;
  generation: GenerationSummary;
}
