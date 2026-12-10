import { activeWorkspaceId, scopedUrl } from "@/utils/workspace-scope";
import { apiFetch, apiUrl, wsUrl } from "@/utils/api";
import {
  BookSocketOperationError,
  runBookSocketOperation,
  type BookWsEvent,
} from "@/utils/book-ws-operation";
import type {
  Book,
  BookDepth,
  BookDetail,
  LearningCapture,
  LearningCaptureStatus,
  BookProposal,
  Page,
  Progress,
  Spine,
  Block,
  GenerationSummary,
  GenerationTiming,
} from "@/utils/book-types";

const BASE = "/api";
const BOOK_WS_PATH = "/ws/books";

export class BookApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly currentRevision?: number,
  ) {
    super(message);
    this.name = "BookApiError";
  }
}

function requestOverSocket<T extends BookWsEvent>(
  message: BookWsEvent,
  resultType: string,
  onEvent?: (event: BookWsEvent) => void,
): Promise<T> {
  return runBookSocketOperation<T>(() => new WebSocket(wsUrl(BOOK_WS_PATH)), {
    message,
    resultType,
    onEvent,
  }).catch((error) => {
    if (error instanceof BookSocketOperationError && error.status) {
      throw new BookApiError(
        error.message,
        error.status,
        error.code,
        error.currentRevision,
      );
    }
    throw error;
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(apiUrl(`${BASE}${path}`), {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let detail: string;
    let code: string | undefined;
    let currentRevision: number | undefined;
    try {
      const data = await res.json();
      const raw = data && (data.detail || data.message);
      if (raw && typeof raw === "object") {
        detail = String(raw.message || raw.code || res.statusText);
        code = raw.code ? String(raw.code) : undefined;
        currentRevision =
          typeof raw.current_revision === "number"
            ? raw.current_revision
            : undefined;
      } else {
        detail = String(raw || res.statusText);
      }
    } catch {
      detail = res.statusText;
    }
    throw new BookApiError(
      `book api ${path} → ${res.status}: ${detail}`,
      res.status,
      code,
      currentRevision,
    );
  }
  return (await res.json()) as T;
}

export interface CreateBookPayload {
  source_refs?: import("@/utils/learning-api").TopicSourceInput[];
  user_intent: string;
  chat_session_id?: string;
  chat_selections?: Array<{ session_id: string; message_ids: number[] }>;
  notebook_refs?: Array<Record<string, unknown>>;
  knowledge_bases?: string[];
  question_categories?: number[];
  question_entries?: number[];
  language?: string;
  fallback_language?: string;
  depth?: BookDepth;
}

/** 每章的生成成本，以内容类型为键。 */
export interface EstimateBasis {
  [contentType: string]: { blocks: number; words: number; seconds: number };
}

export const bookApi = {
  list: () => request<{ books: Book[]; can_create: boolean }>("/books"),

  /**
   * 在给定深度下，每种内容类型单章的成本。
   *
   * 只请求一次；骨架编辑器在本地对其求和，使估算在章节编辑过程中保持实时。
   * 这些数字来自架构师规划时使用的同一套模板，因此不会与现实脱节。
   */
  estimateBasis: (depth: BookDepth = "standard") =>
    request<{ depth: string; basis: EstimateBasis }>(
      `/estimate-basis?depth=${encodeURIComponent(depth)}`,
    ),
  /**
   * 加载一本书。
   *
   * `includeBlocks: false` 返回不含块载荷的章节元数据——已编译书籍的块
   * 携带完整的渲染内容，完整响应会达到数百 KB。只需要章节列表的视图
   * 应当请求摘要。
   */
  get: (book_id: string, options?: { includeBlocks?: boolean }) =>
    request<BookDetail>(
      `/books/${encodeURIComponent(book_id)}` +
        (options?.includeBlocks === false ? "?include_blocks=false" : ""),
    ),
  delete: (book_id: string, workspaceId = activeWorkspaceId()) =>
    request<{ deleted: boolean; book_id: string }>(
      scopedUrl(`/books/${encodeURIComponent(book_id)}`, workspaceId),
      {
        method: "DELETE",
      },
    ),
  previewEdit: (bookId: string, edit: BookEditInput) => request<BookEditProposal>(`/books/${encodeURIComponent(bookId)}/edits/preview`, { method: "POST", body: JSON.stringify(edit) }),
  listEdits: (bookId: string, pageId?: string) => request<{ edits: BookEditProposal[] }>(`/books/${encodeURIComponent(bookId)}/edits${pageId ? `?page_id=${encodeURIComponent(pageId)}` : ""}`),
  applyEdit: (bookId: string, editId: string, revision: number, undo = false) => request<BookEditProposal>(`/books/${encodeURIComponent(bookId)}/edits/${encodeURIComponent(editId)}/${undo ? "undo" : "apply"}`, { method: "POST", body: JSON.stringify({ expected_revision: revision }) }),
  getSpine: (book_id: string) =>
    request<{ spine: Spine }>(`/books/${encodeURIComponent(book_id)}/spine`),
  getPage: (book_id: string, page_id: string) =>
    request<{ page: Page; generation?: GenerationTiming | null }>(
      `/books/${encodeURIComponent(book_id)}/pages/${encodeURIComponent(page_id)}`,
    ),
  create: (
    payload: CreateBookPayload,
    onEvent?: (event: BookWsEvent) => void,
  ) =>
    requestOverSocket<{
      type: "create_result";
      book: Book;
      proposal: BookProposal;
    }>({ type: "create", ...payload }, "create_result", onEvent),
  confirmProposal: (
    book_id: string,
    proposal?: BookProposal,
    expected_revision?: number,
    onEvent?: (event: BookWsEvent) => void,
  ) =>
    requestOverSocket<{
      type: "confirm_proposal_result";
      book: Book;
      spine: Spine;
      book_revision: number;
    }>(
      {
        type: "confirm_proposal",
        book_id,
        proposal: proposal ?? null,
        expected_revision,
      },
      "confirm_proposal_result",
      onEvent,
    ),
  confirmSpine: (
    book_id: string,
    spine?: Spine,
    auto_compile = true,
    expected_revision?: number,
    /**
     * 章节可以包含的块类型。`undefined` 保持书籍当前的选择不变；
     * `[]` 清除限制。
     */
    block_types?: string[],
  ) =>
    request<{ pages: Page[]; book_revision: number }>("/books/confirm-spine", {
      method: "POST",
      body: JSON.stringify({
        book_id,
        spine: spine ?? null,
        auto_compile,
        expected_revision,
        block_types: block_types ?? null,
      }),
    }),

  /** 架构师可规划的块类型，直接来自规划器。 */
  blockTypes: () =>
    request<{
      block_types: Array<{ value: string; planner_default: boolean }>;
    }>("/books/block-types"),
  compilePage: (
    book_id: string,
    page_id: string,
    force = false,
    expected_revision?: number,
    onEvent?: (event: BookWsEvent) => void,
  ) =>
    requestOverSocket<{
      type: "compile_page_result";
      page: Page;
      book_revision: number;
    }>(
      { type: "compile_page", book_id, page_id, force, expected_revision },
      "compile_page_result",
      onEvent,
    ),
  regenerateBlock: (
    book_id: string,
    page_id: string,
    block_id: string,
    params_override?: Record<string, unknown>,
    expected_revision?: number,
    onEvent?: (event: BookWsEvent) => void,
  ) =>
    requestOverSocket<{
      type: "regenerate_block_result";
      block: Block | null;
      book_revision: number;
    }>(
      {
        type: "regenerate_block",
        book_id,
        page_id,
        block_id,
        params_override: params_override ?? null,
        expected_revision,
      },
      "regenerate_block_result",
      onEvent,
    ),

  insertBlock: (params: {
    book_id: string;
    page_id: string;
    block_type: string;
    params?: Record<string, unknown>;
    position?: number;
    compile_now?: boolean;
    expected_revision?: number;
  }) =>
    request<{ block: Block; book_revision: number }>("/books/insert-block", {
      method: "POST",
      body: JSON.stringify({
        compile_now: true,
        ...params,
      }),
    }),

  /** 原地编辑块的正文。仅标题/正文——参见后端说明。 */
  updateBlock: (params: {
    book_id: string;
    page_id: string;
    block_id: string;
    title?: string;
    body?: string;
    expected_revision?: number;
  }) =>
    request<{ block: Block; book_revision: number }>("/books/update-block", {
      method: "POST",
      body: JSON.stringify(params),
    }),

  markVisited: (book_id: string, page_id: string) =>
    request<{ progress: Progress }>("/books/progress/visit", {
      method: "POST",
      body: JSON.stringify({ book_id, page_id }),
    }),

  toggleBookmark: (book_id: string, page_id: string) =>
    request<{ progress: Progress }>("/books/progress/bookmark", {
      method: "POST",
      body: JSON.stringify({ book_id, page_id }),
    }),

  /** Markdown 下载的链接——普通链接，浏览器会直接保存它。 */
  exportUrl: (book_id: string) =>
    apiUrl(`${BASE}/books/${encodeURIComponent(book_id)}/export`),

  deleteBlock: (
    book_id: string,
    page_id: string,
    block_id: string,
    expected_revision?: number,
  ) =>
    request<{ ok: boolean; book_revision: number }>("/books/delete-block", {
      method: "POST",
      body: JSON.stringify({ book_id, page_id, block_id, expected_revision }),
    }),

  moveBlock: (
    book_id: string,
    page_id: string,
    block_id: string,
    new_position: number,
    expected_revision?: number,
  ) =>
    request<{ ok: boolean; book_revision: number }>("/books/move-block", {
      method: "POST",
      body: JSON.stringify({
        book_id,
        page_id,
        block_id,
        new_position,
        expected_revision,
      }),
    }),

  changeBlockType: (params: {
    book_id: string;
    page_id: string;
    block_id: string;
    new_type: string;
    params_override?: Record<string, unknown>;
    expected_revision?: number;
  }) =>
    request<{ block: Block; book_revision: number }>(
      "/books/change-block-type",
      {
        method: "POST",
        body: JSON.stringify(params),
      },
    ),

  deepDive: (params: {
    book_id: string;
    parent_page_id: string;
    topic: string;
    block_id?: string;
    content_type?: string;
    expected_revision?: number;
  }) =>
    request<{ page: Page; book_revision: number }>("/books/deep-dive", {
      method: "POST",
      body: JSON.stringify({ content_type: "concept", ...params }),
    }),

  recordQuizAttempt: (params: {
    book_id: string;
    page_id: string;
    block_id: string;
    question_id?: string;
    user_answer?: string;
    /** 读者已揭示但未自评的笔答可省略此字段。 */
    is_correct?: boolean;
    submission_id?: string;
  }) =>
    request<{ progress: Progress }>("/books/quiz-attempt", {
      method: "POST",
      body: JSON.stringify(params),
    }),

  supplement: (
    book_id: string,
    page_id: string,
    topic: string,
    expected_revision?: number,
  ) =>
    request<{ block: Block; book_revision: number }>("/books/supplement", {
      method: "POST",
      body: JSON.stringify({ book_id, page_id, topic, expected_revision }),
    }),

  setPageChatSession: (book_id: string, page_id: string, session_id: string) =>
    request<{ book: Book }>("/books/page-chat-session", {
      method: "POST",
      body: JSON.stringify({ book_id, page_id, session_id }),
    }),

  /** 重新排队未完成的页面，保留所有已编译的内容。 */
  resume: (book_id: string, expected_revision?: number) =>
    request<{ pages: Page[]; book_revision: number }>("/books/resume", {
      method: "POST",
      body: JSON.stringify({ book_id, expected_revision }),
    }),

  /** 停止排队与进行中的生成，同时保留已完成的输出。 */
  pause: (book_id: string, expected_revision?: number) =>
    request<{ pages: Page[]; book_revision: number }>("/books/pause", {
      method: "POST",
      body: JSON.stringify({ book_id, expected_revision }),
    }),

  /** 破坏性操作：丢弃所有页面并从骨架重新生成。 */
  rebuild: (book_id: string, auto_compile = true, expected_revision?: number) =>
    request<{ pages: Page[]; book_revision: number }>("/books/rebuild", {
      method: "POST",
      body: JSON.stringify({ book_id, auto_compile, expected_revision }),
    }),

  health: (book_id: string) =>
    request<{
      kb_drift: {
        book_id: string;
        has_drift: boolean;
        new_kbs?: string[];
        removed_kbs?: string[];
        changed_kbs?: string[];
        stale_page_ids?: string[];
      };
      log_health: {
        book_id: string;
        total_entries: number;
        error_entries: number;
        block_failures: number;
        last_compile_at?: string;
        last_error_at?: string;
        repeated_failures?: { signature: string; count: number }[];
      };
      generation: GenerationSummary;
    }>(`/books/${encodeURIComponent(book_id)}/health`),

  /** 将当前知识库状态标记为已查看。当上次漂移标记的页面仍在等待重新编译
   *  时会以 409 拒绝；`force` 可强制忽略。 */
  refreshFingerprints: (
    book_id: string,
    force = false,
    expected_revision?: number,
  ) =>
    request<{
      book_id: string;
      kb_fingerprints: Record<string, string>;
      stale_page_ids: string[];
      book_revision: number;
    }>(
      `/books/${encodeURIComponent(book_id)}/refresh-fingerprints?force=${
        force ? "true" : "false"
      }${expected_revision ? `&expected_revision=${expected_revision}` : ""}`,
      { method: "POST" },
    ),

  listLearningCaptures: (book_id: string, status?: LearningCaptureStatus) =>
    request<{ captures: LearningCapture[] }>(
      `/books/${encodeURIComponent(
        book_id,
      )}/learning-captures${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),

  createLearningCapture: (
    book_id: string,
    payload: {
      page_id: string;
      block_id: string;
      source_text: string;
      context_before?: string;
      context_after?: string;
      source_locator?: string;
      book_title?: string;
      chapter_title?: string;
      user_note?: string;
      status?: LearningCaptureStatus;
    },
  ) =>
    request<{ capture: LearningCapture }>(
      `/books/${encodeURIComponent(book_id)}/learning-captures`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  updateLearningCapture: (
    book_id: string,
    capture_id: string,
    payload: {
      status?: LearningCaptureStatus;
      user_note?: string;
      rejected_reason?: string;
    },
  ) =>
    request<{ capture: LearningCapture }>(
      `/books/${encodeURIComponent(book_id)}/learning-captures/${encodeURIComponent(capture_id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
};

// 重新导出，以便调用方继续从 book-api 导入该事件类型。
export type { BookWsEvent } from "@/utils/book-ws-operation";


export interface BookEditInput {
  action: "add_chapter" | "rename_chapter" | "move_chapter" | "delete_chapter" | "add_page" | "rename_page" | "move_page" | "delete_page" | "insert_block" | "extend_page";
  chapter_id?: string; page_id?: string; title?: string; body?: string; position?: number;
  learning_objectives?: string[];
}
export interface BookEditProposal {
  id: string; book_id: string; page_id: string; expected_revision: number; applied_revision?: number;
  status: string; diff: string; source_session_id: string; source_turn_id: string; edit: BookEditInput;
}
