/**
 * 一本书此刻正在做什么，以活动行的形式呈现。
 * ==================================================
 *
 * 一个纯函数，把书籍的*持久*状态（页面、骨架、扫描发现的内容）加上
 * *实时*事件流，转换成与聊天推理追踪相同的呈现形状：一个阶段、一个时钟，
 * 以及每个真实动作对应的一行。
 *
 * 为什么需要两半
 * ---------------
 *
 * 前身只从 WebSocket 流推导一切，而流的历史保存在内存中，上限 400 条事件。
 * 因此在编译中途重新加载——或后端任意一次重启——就会留下一本清单仍显示
 * `compiling`、带着暂停按钮却毫无进展的书。持久的那一半解决了这个问题：
 * 哪些章节存在、哪些已写完，是磁盘上的事实，也正是读者最想知道的大部分。
 * 流只做细化，补上磁盘无法回答的唯一一件事——此刻正在写哪个块。
 *
 * 为什么没有百分比
 * -----------------
 *
 * 旧的读数是 `completed_stages / 6`，把进行中的阶段算作一半，这就是一本
 * 刚开始的书会显示 "8%" 的原因。它既不追踪时间也不追踪工作量，而且在
 * 架构师为每章规划出块之前，也没有可用的诚实分母。所以这里报告它真正
 * 知道的东西：阶段、章节数与已用时间——与一个聊天回合报告的三件事相同。
 */

import type { TFunction } from "i18next";
import type { OrbState } from "@/external/thinking-orbs";

import type { ActivityState } from "@/core/ui/activity-state";

import type { BookProgress, StageId } from "@/utils/book-progress";
import type { Book, GenerationSummary, Page, Spine } from "@/utils/book-types";

export type Translate = TFunction;

/** 书籍整体所处的阶段。 */
export type BookPhase =
  | StageId
  | "paused"
  /** 声称正在编译，实际上没有任何东西在编译它。 */
  | "interrupted"
  | "done";

/** 面板中的一行。 */
export interface BookActivityRow {
  id: string;
  /** 描述动作名称——"Sweep your sources"、"01 · Recursive architecture"。 */
  title: string;
  /** 它触及的具体对象，已格式化。 */
  detail: string;
  state: ActivityState;
  /** 章节行携带其页面，以便该行可以打开它。 */
  pageId?: string;
  /**
   * 尚未开始但欠下的工作。与 `state: "done"` 不同——排队的章节也会携带
   * "done"，因为活动词汇表只有一个静止状态，无法区分"已完成"和"未开始"，
   * 所以需要区分的调用方（只展示已完成内容的历史层）会被告知。
   */
  queued?: boolean;
  /** 第二层级：构成这一章的块。 */
  blocks?: BookActivityBlock[];
}

export interface BookActivityBlock {
  key: string;
  label: string;
  state: ActivityState;
}

export interface BookActivity {
  phase: BookPhase;
  /** 当工作确实正在进行时为 true。 */
  live: boolean;
  /** 标题行。 */
  label: string;
  orb: OrbState;
  orbSpeed: number;
  /**
   * 本次运行开始的 epoch 毫秒数，没有可计时内容时为 `null`。
   *
   * 这里故意不计算流逝的*秒数*。整个值基于书籍和事件流做了记忆化，
   * 因此在内部推导出的时钟只会在事件恰好到达时前进——这正是计时器
   * 在整个阶段期间静止不动、然后突然跳变的原因。
   * 调用方在他们选择执行的每次渲染中自行读取 `Date.now()`。
   */
  runStartedAt: number | null;
  /** 准备阶段行：计划、扫描、骨架、自审、概览。 */
  preparation: BookActivityRow[];
  /** 每章一行，按阅读顺序排列。 */
  chapters: BookActivityRow[];
  /** 在骨架要求的章节中已完成写作的章节数。 */
  chaptersReady: number;
  chaptersTotal: number;
  /** 没有值得展示的内容——没有运行，也没有正在准备的书籍。 */
  empty: boolean;
}

/**
 * 每个阶段对应哪种 orb 动画。
 *
 * 与聊天的映射一样具有语义：扫描对应扫描中的地球仪，骨架对应编织中的
 * 线束，概念图对应正在自行连线的星座，写章节对应起伏的绸带。看过一本书
 * 生成过程的读者会学会从动画读出阶段。
 */
const PHASE_ORB: Record<BookPhase, OrbState> = {
  ideation: "shaping",
  exploration: "searching",
  synthesis: "weaving",
  critique: "solving",
  overview: "connecting",
  compilation: "composing",
  paused: "breathing",
  interrupted: "breathing",
  done: "breathing",
};

/** 静止阶段保持呼吸动画，速度减半：表达"还在这里"，而非"还在工作"。 */
const RESTING_SPEED = 0.5;

const PAGE_STATE: Record<string, ActivityState> = {
  ready: "done",
  partial: "error",
  error: "error",
  planning: "running",
  generating: "running",
  pending: "done",
};

/** `mm:ss`，超过一小时则为 `h:mm:ss`——一本书的编译可能跑那么久。 */
export function formatElapsed(total: number): string {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(minutes).padStart(hours ? 2 : 1, "0");
  const ss = String(secs).padStart(2, "0");
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 面向读者的块类型名称，使用与编辑器相同的键。 */
function blockLabel(type: string, t: Translate): string {
  return type ? t(type) : "";
}

function countConcepts(spine: Spine | null | undefined): number {
  const nodes = spine?.concept_graph?.nodes;
  return Array.isArray(nodes) ? nodes.length : 0;
}

/**
 * 第一章被写出之前所有事项的行。
 *
 * 每行的状态优先来自持久证据（存在提案、扫描留下了 `source_quality`
 * 报告、存在骨架），再回退到实时阶段表，因此这些行与章节行一样能在
 * 重新加载后幸存。
 */
function preparationRows(
  book: Book | null,
  spine: Spine | null | undefined,
  pages: Page[],
  progress: BookProgress,
  t: Translate,
): BookActivityRow[] {
  const stage = (id: StageId) => progress.stages[id];
  const rows: BookActivityRow[] = [];

  // ── 计划 ───────────────────────────────────────────────────────────
  const proposal = book?.proposal || null;
  const plannedChapters =
    spine?.chapters?.filter((chapter) => !chapter.auto_overview).length ||
    proposal?.estimated_chapters ||
    0;
  const ideationDone = Boolean(proposal) || stage("ideation").state === "completed";
  rows.push({
    id: "ideation",
    title: t("Draft the plan"),
    detail: plannedChapters
      ? t("{{count}} chapters", { count: plannedChapters })
      : ideationDone
        ? ""
        : t("Reading your intent…"),
    state: ideationDone ? "done" : stage("ideation").state === "error" ? "error" : "running",
  });

  // ── 来源扫描 ───────────────────────────────────────────────────────
  const quality = (book?.metadata?.source_quality as
    | { chunk_count?: number; requested_kbs?: string[]; warnings?: string[] }
    | undefined) || undefined;
  const explorationFailed =
    Boolean(book?.metadata?.exploration_failed) || stage("exploration").state === "error";
  const sweepQueries = progress.exploration.queryCount;
  const sweepChunks = progress.exploration.chunkCount || quality?.chunk_count || 0;
  // 未选择任何来源不是失败，也不是沉默——它正是这本书读起来如此的原因，
  // 所以应当直说。
  //
  // ``requested_kbs`` 只覆盖知识库。由笔记、聊天或文档构建的书没有知识库，
  // 但并非没有来源：不能告诉读者它读的是通用知识（#2762 评审）。
  const noSources =
    !!quality &&
    !(quality.requested_kbs || []).length &&
    !(book?.knowledge_bases || []).length &&
    !(book?.sources || []).length &&
    !sweepChunks &&
    !explorationFailed;
  const sweepDone = Boolean(quality) || stage("exploration").state === "completed";
  if (sweepDone || stage("exploration").state !== "pending" || explorationFailed) {
    rows.push({
      id: "exploration",
      title: t("Sweep your sources"),
      detail: explorationFailed
        ? t("Retrieval failed — written from the plan alone")
        : noSources
          ? t("No sources selected — general knowledge")
          : sweepQueries
            ? t("{{queries}} queries · {{chunks}} chunks", {
                queries: sweepQueries,
                chunks: sweepChunks,
              })
            : sweepChunks
              ? t("{{count}} chunks", { count: sweepChunks })
              : t("Searching your knowledge bases…"),
      state: explorationFailed ? "error" : sweepDone ? "done" : "running",
    });
  }

  // ── 骨架 ───────────────────────────────────────────────────────────
  const spineDone = Boolean(spine?.chapters?.length) || stage("synthesis").state === "completed";
  const concepts = countConcepts(spine) || progress.synthesis.conceptNodes;
  rows.push({
    id: "synthesis",
    title: t("Synthesise the spine"),
    detail: spineDone
      ? concepts
        ? t("{{chapters}} chapters · {{concepts}} concepts", {
            chapters: plannedChapters,
            concepts,
          })
        : t("{{count}} chapters", { count: plannedChapters })
      : progress.synthesis.rounds
        ? t("Round {{count}}", { count: progress.synthesis.rounds })
        : t("Drafting the chapter order…"),
    state: spineDone ? "done" : stage("synthesis").state === "running" ? "running" : "done",
  });

  // ── 自审，仅在实际运行时出现 ───────────────────────────────────────
  if (progress.critique.rounds > 0) {
    rows.push({
      id: "critique",
      title: t("Self-review the spine"),
      // "1 轮 · 0 问题"读起来像一次空手而归的测量。事实恰恰相反：
      // 评审没有发现任何需要修改之处，这是好结果，值得明说。
      detail: progress.critique.issues
        ? t("{{rounds}} rounds · {{issues}} issues", {
            rounds: progress.critique.rounds,
            issues: progress.critique.issues,
          })
        : t("{{count}} rounds · nothing to change", {
            count: progress.critique.rounds,
          }),
      state: stage("critique").state === "running" ? "running" : "done",
    });
  }

  // ── 概览章节 ───────────────────────────────────────────────────────
  const overview = pages.find((page) => page.content_type === "overview");
  if (overview || stage("overview").state !== "pending") {
    const state: ActivityState = overview
      ? PAGE_STATE[overview.status] || "done"
      : stage("overview").state === "running"
        ? "running"
        : "done";
    rows.push({
      id: "overview",
      title: t("Build the overview"),
      detail:
        overview && overview.status === "ready"
          ? t("Concept map · chapter index")
          : state === "running"
            ? t("Mapping the chapters…")
            : "",
      state,
      pageId: overview?.id,
    });
  }

  return rows;
}

/** 每章一行：持久状态，实时的块级细节。 */
function chapterRows(
  pages: Page[],
  progress: BookProgress,
  t: Translate,
): BookActivityRow[] {
  return pages
    .filter((page) => page.content_type !== "overview" && !page.parent_page_id)
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((page, index) => {
      const live = progress.pages[page.id];
      const durableState = PAGE_STATE[page.status] || "done";
      // 流在设计上就领先于清单——章节会在其页面被保存为 ready 之前
      // 很早就逐块上报。
      const state: ActivityState =
        live?.live && durableState !== "error" ? "running" : durableState;
      const blockCount = page.block_count ?? page.blocks.length;
      const planned = live?.planned?.length || 0;

      let detail = "";
      if (state === "error") {
        detail = page.error
          ? page.error.slice(0, 90)
          : t("Some blocks failed");
      } else if (live?.planning) {
        detail = t("Planning the blocks…");
      } else if (state === "running") {
        const written = live?.done ?? 0;
        const current = blockLabel(live?.current || "", t);
        const of = planned
          ? t("{{done}}/{{total}} blocks", { done: written, total: planned })
          : t("{{count}} blocks", { count: written });
        detail = current ? `${t("Writing {{block}}", { block: current })} · ${of}` : of;
      } else if (page.status === "pending") {
        detail = t("Queued");
      } else if (blockCount) {
        detail = t("{{count}} blocks", { count: blockCount });
      }

      // 第二层级：架构师规划出的块，已写完的会被标记。只有正在写作时才值得
      // 展开——已完成章节的块就是章节本身，一次点击即可到达。
      const blocks: BookActivityBlock[] | undefined =
        state === "running" && planned
          ? live!.planned.map((type, position) => ({
              key: `${page.id}:${position}`,
              label: blockLabel(type, t),
              state:
                position < (live!.done ?? 0)
                  ? "done"
                  : type === live!.current
                    ? "running"
                    : "done",
            }))
          : undefined;

      return {
        id: page.id,
        pageId: page.id,
        title: `${String(index + 1).padStart(2, "0")} · ${page.title || t("Untitled")}`,
        detail,
        state,
        queued: state !== "running" && page.status === "pending",
        blocks,
      };
    });
}

/**
 * 整个面板，由持久状态加上实时流构成。
 *
 * `now` 是一个参数，这样时钟由调用方持有（每个面板一个定时器，
 * 而不是每行一个），测试也不必等待真实时间。
 */
export function buildBookActivity({
  book,
  pages,
  spine,
  generation,
  progress,
  t,
}: {
  book: Book | null;
  pages: Page[];
  spine?: Spine | null;
  /**
   * 后端对本次运行自身的判断，来自 `GET /books/{id}`。它是唯一能区分
   * "正在编译"与"进程死亡时正在编译"的来源，因为这个答案存在于运行时
   * 表中，而不是磁盘上。
   */
  generation?: GenerationSummary | null;
  progress: BookProgress;
  t: Translate;
}): BookActivity {
  const status = book?.status;
  const chapters = chapterRows(pages, progress, t);
  const written = pages.filter(
    (page) => page.content_type !== "overview" && page.status === "ready",
  ).length;
  const chaptersTotal = chapters.length;

  const preparation = preparationRows(book || null, spine, pages, progress, t);
  const liveChapter = chapters.find((row) => row.state === "running");
  const runningPrep = preparation.find((row) => row.state === "running");

  // 是否确实有工作正在进行。拿到后端的答案时以后端为准——
  // 它知道 worker 是否存在，这是存储的状态无法回答的唯一问题。
  const backendWorking = generation?.working;
  const interrupted = Boolean(generation?.interrupted);
  const streamLive = Boolean(liveChapter || runningPrep);
  const live =
    status === "paused" || interrupted
      ? false
      : backendWorking === undefined
        ? streamLive || status === "compiling"
        : backendWorking || streamLive;

  let phase: BookPhase;
  if (status === "paused") phase = "paused";
  else if (interrupted) phase = "interrupted";
  else if (liveChapter || status === "compiling") phase = "compilation";
  else if (runningPrep) phase = runningPrep.id as StageId;
  else if (status === "ready") phase = "done";
  else phase = "compilation";

  let label: string;
  if (phase === "paused") {
    label = t("Generation paused");
  } else if (phase === "interrupted") {
    label = t("Generation stopped unexpectedly");
  } else if (phase === "done" || (!live && written >= chaptersTotal && chaptersTotal > 0)) {
    label = t("{{count}} chapters written", { count: written });
  } else if (liveChapter) {
    label = t("Writing {{title}}", { title: liveChapter.title.replace(/^\d+ · /, "") });
  } else if (runningPrep) {
    label = runningPrep.title;
  } else if (chaptersTotal) {
    // 章节计数器会渲染在这一行旁边，如果这里再写"第 1 / 2 章"，
    // 会在同一行把同一个事实打印两遍。所以改说正在做的工作。
    label = t("Writing the remaining chapters");
  } else {
    label = t("Preparing your book");
  }

  const settledPhase = !live;
  /**
   * 本次运行已经持续了多久。
   *
   * 引擎在开始或恢复编译时标记 `started_at`，因此这对每个观看者都是同一个
   * 数字，并能在重新加载后幸存。只有 ideation 阶段——此时还没有书可以
   * 打时间戳——才回退到本标签页看到的第一个事件，那正是这次运行真正开始
   * 的时刻。
   */
  const runStart = generation?.started_at
    ? generation.started_at * 1000
    : // 仅当本标签页真正目睹了运行开始时才使用。流会在每次（重新）连接时
      // 重放最近的历史，因此重新加载后 `progress.startedAt` 只是"现在"——
      // 以它计时会把页面打开的时长当作运行的时长。
      streamLive
      ? progress.startedAt || 0
      : 0;

  return {
    phase,
    live,
    label,
    orb: PHASE_ORB[phase],
    orbSpeed: settledPhase ? RESTING_SPEED : 1,
    runStartedAt: live && runStart ? runStart : null,
    preparation,
    chapters,
    chaptersReady: written,
    chaptersTotal,
    empty: !chaptersTotal && !book?.proposal && progress.startedAt === 0,
  };
}
