/**
 * Book Engine 进度模型
 * ==========================
 *
 * 一个纯 reducer，把 BookEngine 输出的原始 `BookWsEvent` 流转换为
 * 清理过的 `BookProgress` 快照。`buildBookActivity` 把该快照与书籍的
 * 持久状态合并，`BookGenerationActivity` 渲染结果——reducer 让 UI 保持
 * 纯展示。
 *
 * 阶段顺序与实际流水线一致：
 *
 *   ideation → exploration → synthesis（含 critique 子轮次）→
 *   overview（引擎注入）→ compilation（逐页块流）
 */

import type { BookWsEvent } from "@/utils/book-api";

export type StageId =
  | "ideation"
  | "exploration"
  | "synthesis"
  | "critique"
  | "overview"
  | "compilation";

export type StageState = "pending" | "running" | "completed" | "error";

/**
 * 一个流水线阶段所处的状态。
 *
 * 只保留 state，因为只有 state 被读取。阶段过去还携带 `label`、
 * `description` 和格式化后的 `detail`，全部是为 `BookProgressTimeline` 的
 * 六个芯片写的——它们与 `buildBookActivity` 如今从书籍本身派生的内容重复，
 * 而且用的是流水线的词汇而非读者的词汇。
 */
export interface StageView {
  id: StageId;
  state: StageState;
}

/**
 * 实时流对一个正在写作的章节所了解的信息。
 *
 * 引擎一直在发送这些信息——`page_planned` 携带架构师选择的块类型，每个块
 * 都会宣布自己的开始与结束。时间线过去把这一切丢掉，只保留两个累计总数，
 * 以至于观看章节编译的读者只能看到百分比在动，却永远看不到*正在写什么*。
 * 这就是缺失的另一半。
 *
 * 只保留实时数据，而且是有意为之：持久的那一半（哪些章节存在、哪些完成）
 * 来自书籍自身的页面，这也是编译中途刷新不再清空面板的原因。
 */
export interface PageActivity {
  pageId: string;
  /** 架构师规划出的块类型，按顺序排列。在 `page_planned` 之前为空。 */
  planned: string[];
  /** 已完成的块数（无论成败）——"3/5 blocks" 的分子。 */
  done: number;
  /** 此刻正在写的块类型，块与块之间为 `""`。 */
  current: string;
  /** 流是否仍在报告本章的工作？ */
  live: boolean;
  /** 在 `page_planning` 与 `page_planned` 之间为 true。 */
  planning: boolean;
}

/**
 * 实时流对本次运行已经确立的信息。
 *
 * 只保留有读取方的内容。前身还携带滚动更新的 `message` 标题、`updatedAt`、
 * `pageOrder`、一份 `STAGE_ORDER` 副本，以及十一个聚合计数器
 * （`pagesPlanned`、`blocksReady`、`conceptEdges`、`lastVerdict`……）——
 * 即 `BookProgressTimeline` 打印在页脚条上的统计。如今章节行自己上报进度，
 * 这些聚合值已无人读取，而每个事件却都在为维护它们付出代价。
 */
export interface BookProgress {
  /** 本次运行属于哪本书——防止两次运行被混在一起。 */
  bookId: string | null;
  stages: Record<StageId, StageView>;
  /** 每章的实时细节，以页面 id 为键。 */
  pages: Record<string, PageActivity>;
  /** 本次运行第一个事件到达的时间——运行的时钟起点。 */
  startedAt: number;
  exploration: { queryCount: number; chunkCount: number };
  synthesis: { rounds: number; conceptNodes: number };
  critique: { rounds: number; issues: number };
}

export const STAGE_ORDER: StageId[] = [
  "ideation",
  "exploration",
  "synthesis",
  "critique",
  "overview",
  "compilation",
];


export function emptyBookProgress(): BookProgress {
  const stages = Object.fromEntries(
    STAGE_ORDER.map((id) => [
      id,
      { id, state: "pending" as StageState },
    ]),
  ) as Record<StageId, StageView>;
  return {
    bookId: null,
    stages,
    pages: {},
    startedAt: 0,
    exploration: { queryCount: 0, chunkCount: 0 },
    synthesis: { rounds: 0, conceptNodes: 0 },
    critique: { rounds: 0, issues: 0 },
  };
}


function patchStage(
  state: BookProgress,
  id: StageId,
  patch: Partial<StageView>,
): BookProgress {
  return {
    ...state,
    stages: { ...state.stages, [id]: { ...state.stages[id], ...patch } },
  };
}

function startStage(state: BookProgress, id: StageId): BookProgress {
  // 关闭此前从未报告结束的阶段，这样即使丢失事件，运行也始终按顺序呈现。
  let next = state;
  for (const sid of STAGE_ORDER) {
    if (sid === id) break;
    const s = next.stages[sid].state;
    if (s === "pending" || s === "running") {
      next = patchStage(next, sid, { state: "completed" });
    }
  }
  return patchStage(next, id, { state: "running" });
}

function completeStage(state: BookProgress, id: StageId): BookProgress {
  // 已报告失败的阶段保持失败：流水线退出 `async with` 时仍会发出
  // stage_end，若让它覆盖错误，一次一无所获的扫描反而会显示绿色对勾。
  if (state.stages[id]?.state === "error") return state;
  return patchStage(state, id, { state: "completed" });
}

function asNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") return Object.keys(value).length;
  return 0;
}

function asString(value: unknown): string {
  return value == null ? "" : String(value);
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(asString).filter(Boolean) : [];
}

/** 停止报告所有章节的实时工作——运行已结束或已停止。 */
function settle(
  pages: Record<string, PageActivity>,
): Record<string, PageActivity> {
  const next: Record<string, PageActivity> = {};
  for (const [id, page] of Object.entries(pages)) {
    next[id] = page.live
      ? { ...page, live: false, planning: false, current: "" }
      : page;
  }
  return next;
}

/** 修补一个章节的实时切片，首次出现时注册它。 */
function patchPage(
  state: BookProgress,
  pageId: string,
  patch: Partial<PageActivity>,
): BookProgress {
  if (!pageId) return state;
  const base: PageActivity = state.pages[pageId] ?? {
    pageId,
    planned: [],
    done: 0,
    current: "",
    live: false,
    planning: false,
  };
  return {
    ...state,
    pages: { ...state.pages, [pageId]: { ...base, ...patch } },
  };
}

/** Reducer：处理单个 WS 事件并返回下一个快照。 */
export const RESET_BOOK_PROGRESS = { type: "__reset" } as const;

export function reduceBookEvent(
  state: BookProgress,
  event: BookWsEvent,
): BookProgress {
  const meta = (event.metadata as Record<string, unknown> | undefined) || {};
  const stage = String((event as { stage?: string }).stage || "");
  const rawKind = String(
    (event.content as string) || (meta.kind as string) || "",
  );
  const eventType = String(event.type || "");

  // 显式重置——时间线只属于一本书的运行。选择另一本书（或新建一本书）
  // 不得继承上一本书的阶段。
  if (eventType === "__reset") return emptyBookProgress();

  // 与当前追踪的书 id 相冲突意味着流已经切换；干净地重新开始，
  // 而不是把两次运行混进同一条时间线。
  const incomingBookId = asString(meta.book_id);
  if (incomingBookId && state.bookId && incomingBookId !== state.bookId) {
    state = emptyBookProgress();
  }

  let next: BookProgress = state;
  if (incomingBookId && next.bookId == null) {
    next = { ...next, bookId: incomingBookId };
  }
  // 运行的时钟从第一个事件开始，而不是挂载时：面板也会挂载在
  // 完全没有在生成的书上。
  if (!next.startedAt) next = { ...next, startedAt: Date.now() };
  const pageId = asString(meta.page_id);

  // 来自通用流事件的 STAGE_BEGIN / STAGE_END。
  if ((STAGE_ORDER as string[]).includes(stage)) {
    if (eventType === "stage_start") next = startStage(next, stage as StageId);
    if (eventType === "stage_end") next = completeStage(next, stage as StageId);
  }

  switch (rawKind) {
    case "proposal_ready":
      next = completeStage(startStage(next, "ideation"), "ideation");
      break;
    case "exploration_ready": {
      const coverage = meta.coverage as Record<string, unknown> | undefined;
      next = completeStage(startStage(next, "exploration"), "exploration");
      next = {
        ...next,
        exploration: {
          queryCount: asNumber(meta.queries),
          chunkCount: coverage
            ? Object.values(coverage).reduce<number>(
                (total, value) => total + asNumber(value),
                0,
              )
            : 0,
        },
      };
      break;
    }
    case "exploration_failed":
      // 该阶段随后仍会发出 stage_end；以错误为准，避免面板声称扫描成功。
      next = patchStage(next, "exploration", { state: "error" });
      break;
    case "spine_round": {
      const isCritique = asString(meta.round).startsWith("critique");
      next = startStage(next, isCritique ? "critique" : "synthesis");
      next = isCritique
        ? {
            ...next,
            critique: {
              rounds: next.critique.rounds + 1,
              issues: asNumber(meta.issue_count),
            },
          }
        : {
            ...next,
            synthesis: { ...next.synthesis, rounds: next.synthesis.rounds + 1 },
          };
      break;
    }
    case "spine_ready":
      // 骨架就绪后，synthesis 与 critique 均告完成。
      next = completeStage(startStage(next, "synthesis"), "synthesis");
      next = patchStage(next, "critique", { state: "completed" });
      next = {
        ...next,
        synthesis: {
          ...next.synthesis,
          conceptNodes: asNumber(meta.concept_node_count),
        },
      };
      break;
    case "page_compile_started":
      next = patchPage(startStage(next, "compilation"), pageId, { live: true });
      break;
    case "page_planning":
      next = patchPage(startStage(next, "compilation"), pageId, {
        live: true,
        planning: true,
      });
      break;
    case "page_planned":
      next = patchPage(startStage(next, "compilation"), pageId, {
        planned: asStrings(meta.block_types),
        planning: false,
        live: true,
      });
      break;
    case "block_started":
      next = patchPage(next, pageId, {
        current: asString(meta.block_type),
        live: true,
      });
      break;
    case "block_ready":
    case "block_error":
      // 两者都推进计数："3/5 blocks" 表示本章已被尝试的比例。
      // 某个块是否失败属于章节自身的状态，面板从书籍而非流中读取。
      next = patchPage(next, pageId, {
        done: (next.pages[pageId]?.done ?? 0) + 1,
        current: "",
      });
      break;
    case "page_compiled":
    case "page_ready":
      next = patchPage(startStage(next, "compilation"), pageId, {
        live: false,
        planning: false,
        current: "",
      });
      // 引擎会在任何普通页面之前先物化概览，因此第一个完成的章节
      // 也会让该阶段落定。
      if (next.stages.overview.state !== "completed") {
        next = patchStage(next, "overview", { state: "completed" });
      }
      break;
    case "overview_ready":
      next = completeStage(startStage(next, "overview"), "overview");
      break;
    case "book_ready":
    case "compilation_complete":
      next = completeStage(next, "compilation");
      next = { ...next, pages: settle(next.pages) };
      break;
    case "compilation_paused":
      // 已经没有任何东西在运行，因此任何章节行都不得继续"呼吸"。
      next = { ...next, pages: settle(next.pages) };
      break;
    default:
      break;
  }

  // 流级错误 → 标记当时正在运行的阶段。
  if (eventType === "error") {
    const running = STAGE_ORDER.find(
      (id) => next.stages[id].state === "running",
    );
    if (running) next = patchStage(next, running, { state: "error" });
  }

  return next;
}
