import { ChevronDown, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import InlineMarkdown from "@/widgets/common/InlineMarkdown";
import { useCardSubmission } from "@/hooks/use-card-submission";
import { REPLY_NOT_DELIVERED } from "@/utils/ask-user-state";
import { decodeEscapedUnicodeForDisplay } from "@/utils/markdown-display";
import {
  readPosedQuestion,
  type MasteryQuestion,
} from "@/utils/mastery-question";
import {
  presentedPagesOfToolResult,
  type PresentedPage,
} from "@/utils/mastery-source-pages";
import { shouldAppendEventContent } from "@/utils/stream";
import { hasRenderableCallTrace } from "@/modules/chat/trace/selectors";
import type { StreamEvent } from "@/modules/chat/model/protocol";

/**
 * v3 ``ask_user`` 载荷。对应 ``deeptutor.tools.ask_user.AskUserPayload``。
 *
 * 每个问题渲染为卡片上的一个标签页（若有简短的 ``header`` 则以其命名）；
 * 用户可自由切换标签页，逐题作答（或跳过），并通过底部的
 * "Submit answers" 按钮一次性提交。选项携带简短的 ``label`` 以及可选的
 * ``description``，说明选中它意味着什么——
 * 对标 Claude Code 的 ``AskUserQuestion``。前端内部始终
 * 使用 v3 结构——旧版载荷（纯字符串选项、单问题）会在提取时被规范化。
 */
export interface AskUserOption {
  label: string;
  description: string | null;
}

export interface AskUserQuestion {
  id: string;
  prompt: string;
  header: string | null;
  multi_select: boolean;
  options: AskUserOption[];
  allow_free_text: boolean;
  placeholder: string | null;
}

export interface AskUserPayload {
  intro: string | null;
  questions: AskUserQuestion[];
}

export interface AskUserAnswer {
  questionId: string;
  /** 空字符串 = 已跳过 / 未作答。 */
  text: string;
}

/**
 * 聊天界面从助手消息事件流中读取的打包数据。总是整体返回，
 * 使卡片能以 ``interactive``（仍在等待用户）或 ``resolved``
 * （只读问答摘要）模式渲染，同时不丢失其在聊天
 * 历史中的位置。仅当消息完全没有 ``ask_user``
 * 工具结果时才返回 ``null``。
 */
export interface AskUserCardData {
  payload: AskUserPayload;
  /** 用户已提交时存在；仍在等待时为 ``null``。 */
  answers: AskUserAnswer[] | null;
  resolved: boolean;
  /**
   * 模型仍在编写本次调用的参数：卡片是根据部分 JSON（``ask_user_draft`` 事件）
   * 构建的预览，其选项可能只写了一半。在派发的 ``tool_result`` 用真实载荷
   * 替换它之前，卡片以只读方式渲染——回答一个尚未问完的问题，
   * 等于对一个后端从未见过的卡片提交答案。
   */
  streaming?: boolean;
}

/**
 * 预览与其派发的调用以此标识相互对应。Responses-API
 * 调用以 ``"<call id>|<output item id>"`` 派发，而构建预览的
 * 参数增量只携带调用 id，因此两侧都丢弃后缀。
 */
function askUserCallKey(id: string | null): string | null {
  if (!id) return null;
  const [callId] = id.split("|", 1);
  return callId || null;
}

/**
 * 从助手消息的事件中读取 ``ask_user`` 卡片数据。
 *
 * 按顺序（从旧到新）遍历事件，使一轮对话中的多个 ``ask_user``
 * 调用按顺序渲染为各自独立的问答摘要。
 * 目前只有*最新*的未解决卡片是可交互的；较旧的卡片
 * 由携带 ``ask_user_resolved=true`` 的对应 ``progress``
 * 事件强制进入 resolved 模式（理想情况下还带有
 * ``ask_user_tool_call_id``，用于将解决结果匹配到正确的
 * 问题卡片）。
 *
 * 返回最近一张卡片供调用方渲染。（包含多个 ask_user 调用的
 * 历史轮次会折叠到最后一个——全部展示会弄乱聊天历史；
 * 其余的反正可以在底层的工具追踪视图中看到。）
 */
/**
 * ``ask_user_draft`` 事件所携带的卡片预览（如果有）。
 *
 * 由后端在模型编写调用参数时发出，使卡片可以先带着引言出现并就地增长选项，
 * 而不是在静默停顿后整体落地。返回载荷及其预览的调用，
 * 使派发的结果能替换正确的卡片。
 */
function readAskUserDraft(
  event: StreamEvent,
): { payload: AskUserPayload; callKey: string | null } | null {
  if (event.type !== "progress") return null;
  const meta = (event.metadata ?? {}) as Record<string, unknown>;
  const draft = meta.ask_user_draft;
  if (!draft || typeof draft !== "object") return null;
  const payload = normaliseAskUserPayload(draft, { allowNoQuestions: true });
  if (!payload) return null;
  return {
    payload,
    callKey: askUserCallKey(
      typeof meta.draft_call_id === "string" ? meta.draft_call_id : null,
    ),
  };
}

export function extractAskUserPayload(
  events: StreamEvent[] | undefined,
  /**
   * ``streaming`` 表示该轮对话的状态。模型仍在编写的卡片只在该轮运行期间
   * 提供：一旦结束，一个从未成为派发调用的预览就是没人能回答的卡片。参见
   * ``extractMessageSegments``，它出于同样的原因丢弃此类分段。
   */
  { streaming = false }: { streaming?: boolean } = {},
): AskUserCardData | null {
  if (!events || events.length === 0) return null;

  let latest: {
    payload: AskUserPayload;
    toolCallId: string | null;
    streaming?: boolean;
  } | null = null;
  let resolution: {
    toolCallId: string | null;
    answers: AskUserAnswer[];
    text: string;
  } | null = null;

  for (const event of events) {
    const meta = (event.metadata ?? {}) as Record<string, unknown>;
    if (event.type === "tool_result") {
      const toolMetadata = meta.tool_metadata;
      if (!toolMetadata || typeof toolMetadata !== "object") continue;
      const askUser = (toolMetadata as Record<string, unknown>).ask_user;
      const normalised = normaliseAskUserPayload(askUser);
      if (!normalised) continue;
      latest = {
        payload: normalised,
        toolCallId:
          (event as { tool_call_id?: string }).tool_call_id ??
          (typeof meta.tool_call_id === "string" ? meta.tool_call_id : null),
      };
      resolution = null;
      continue;
    }
    const draft = streaming ? readAskUserDraft(event) : null;
    if (draft) {
      // 预览只代表尚未派发的卡片；真实结果会在上面覆盖它。
      latest = {
        payload: draft.payload,
        toolCallId: draft.callKey,
        streaming: true,
      };
      resolution = null;
      continue;
    }
    if (event.type === "progress" && meta.ask_user_resolved) {
      const answersRaw = Array.isArray(meta.answers)
        ? (meta.answers as unknown[])
        : [];
      resolution = {
        toolCallId:
          typeof meta.ask_user_tool_call_id === "string"
            ? meta.ask_user_tool_call_id
            : null,
        answers: answersRaw
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const obj = entry as Record<string, unknown>;
            const qid = String(obj.questionId || obj.id || "").trim();
            if (!qid) return null;
            return { questionId: qid, text: String(obj.text || "") };
          })
          .filter((a): a is AskUserAnswer => a !== null),
        text:
          typeof meta.reply_preview === "string"
            ? (meta.reply_preview as string)
            : "",
      };
    }
  }

  if (!latest) return null;

  if (
    resolution &&
    (resolution.toolCallId === latest.toolCallId || latest.toolCallId === null)
  ) {
    const answers =
      resolution.answers.length > 0
        ? resolution.answers
        : // 旧版的纯文本解决结果：回填为附加在（第一个）问题上的单条合成
          // 答案，使已解决视图仍有内容可显示。
          latest.payload.questions.length > 0
          ? [
              {
                questionId: latest.payload.questions[0].id,
                text: resolution.text || "",
              },
            ]
          : [];
    return { payload: latest.payload, answers, resolved: true };
  }

  return {
    payload: latest.payload,
    answers: null,
    resolved: false,
    streaming: latest.streaming ?? false,
  };
}

/**
 * 交织的消息正文。按产出顺序正向遍历事件流并输出分段序列，
 * 使 ``ask_user`` 工具结果之前生成的文本渲染在卡片上方，
 * 恢复迭代生成的文本渲染在其下方。默认聊天界面用它来代替
 * 将扁平 ``msg.content`` 块与固定在底部的卡片配对的做法。
 *
 * 每个 ``ask_user`` 工具结果都成为拥有自己解决状态的独立分段——
 * 一轮中的多个 ask_user 调用按流顺序渲染为独立卡片。
 * 只有最新的未解决卡片可交互；已解决的卡片显示其问答摘要。
 *
 * 轮次流式进行时，文本来自 ``content`` 事件。一旦结束，
 * 消息只保留其追踪的语义预览——工具调用、卡片、终止帧——
 * 会话端点在重新加载时也提供相同的预览，因此没有内容事件可读。
 * 答案本身仍保存在 ``answerContent`` 中；传入它，当事件不携带文本时，
 * 正文将依据它来排版，并按各卡片解决时盖的 ``assistant_content_offset``
 * 戳在卡片周围切分。没有偏移的卡片会拿走其上方全部剩余文本，
 * 这对结束本轮的卡片（掌握度问题）是精确的，对从未盖戳的更早内容
 * 也是自然的阅读顺序。
 */
export type MessageSegment =
  | { kind: "text"; text: string; key: string }
  | {
      kind: "ask_user";
      data: AskUserCardData;
      toolCallId: string | null;
      key: string;
    }
  /**
   * 一个已提出的掌握度问题。它是独立分段，而非带标记的 `ask_user` 分段：
   * 它渲染的学习卡片需要目标、作答与判定，且它由下一条消息回答，
   * 而不是通过解决本轮的暂停。`lib/mastery-question` 定义其结构；
   * 这里的排版只负责放置它。
   */
  | {
      kind: "mastery_question";
      question: MasteryQuestion;
      toolCallId: string | null;
      key: string;
    }
  /**
   * 导师通过 `rag` 调用展示的来源页面，显示在进行该调用时正在编写的文本
   * 正下方。它是卡片而非追踪素材：页面是课程的一部分，
   * 不得随周围的演算过程一起折叠收起。
   */
  | {
      kind: "source_view";
      pages: PresentedPage[];
      toolCallId: string | null;
      key: string;
    }
  /**
   * 一段连续的工作——工具调用、其结果、围绕它们的推理——
   * 精确渲染在它发生的位置，介于引出它的文本与随后的文本之间。
   * 这正是消息读起来像终端智能体的原因：说明要做什么，做，说明结果。
   *
   * 一些答案文本之后一旦有追踪事件到达，区域即开启；
   * 下一文本段开始时关闭。
   */
  | { kind: "trace"; events: StreamEvent[]; key: string }
  /**
   * 学习者在轮次运行期间发送的内容，位于轮次读取它的那一步。
   * 它在此处切分消息：上方的工作是在不知道它的前提下完成的，
   * 下方的所有工作都是在知晓它之后完成的。
   */
  | { kind: "user_input"; messages: string[]; key: string };

/** 若该事件是 ``user_input`` 行，则为其声称本轮读取的消息。 */
function readUserInputs(event: StreamEvent): string[] | null {
  const meta = (event.metadata ?? {}) as Record<string, unknown>;
  if (event.type !== "progress" || meta.trace_kind !== "user_input") {
    return null;
  }
  const inputs = Array.isArray(meta.user_inputs) ? meta.user_inputs : [];
  return inputs
    .map((item) =>
      item && typeof item === "object"
        ? String((item as Record<string, unknown>).content ?? "").trim()
        : "",
    )
    .filter(Boolean);
}

/** 该事件可对应的所有 id，用于将行与其调用匹配。 */
function callIdsOf(event: StreamEvent): string[] {
  const meta = (event.metadata ?? {}) as Record<string, unknown>;
  return [
    (event as { tool_call_id?: string }).tool_call_id,
    typeof meta.tool_call_id === "string" ? meta.tool_call_id : undefined,
    typeof meta.call_id === "string" ? meta.call_id : undefined,
  ].filter((id): id is string => Boolean(id));
}

export function extractMessageSegments(
  events: StreamEvent[] | undefined,
  answerContent = "",
  /**
   * ``streaming`` 是轮次自身的状态，不是卡片的。预览卡片只在编写它的轮次
   * 仍在运行期间保留：一旦轮次结束，从未成为派发调用的预览就是没人能回答
   * 的卡片，因此被丢弃而非留在历史中。（预览也不属于持久化轮次的事件预览，
   * 因此重新加载的消息本来就不会有。）
   */
  { streaming = false }: { streaming?: boolean } = {},
): MessageSegment[] {
  if (!events || events.length === 0) return [];

  const segments: MessageSegment[] = [];
  // 当卡片事件有记录时，按分段索引记录卡片在答案文本中的位置。
  // 仅下方已结束状态的排版需要。
  const answerOffsets = new Map<number, number>();
  // 按 tool_call_id 记录每个 ask_user 分段的索引，使之后携带
  // ``ask_user_resolved`` 的 ``progress`` 事件无需二次遍历
  // 即可将匹配卡片切换到已解决模式。
  const byToolCall = new Map<string, number>();
  const seenAskUserCards = new Set<string>();
  // 预览卡片，按其预览的调用为键，使每个后续草稿就地更新自己的卡片，
  // 且派发结果之后替换同一分段——卡片永不卸载、永不重复。
  const draftsByCall = new Map<string, number>();
  // 调用 id 始终未到达的预览所在位置（若有）：即使供应商流式传输参数时
  // 没有调用 id，也能得到一张持续增长的卡片。
  let anonymousDraftIdx: number | null = null;
  let pendingTextIdx: number | null = null;
  let pendingTraceIdx: number | null = null;
  let seq = 0;
  // 读者看到的卡片对应的调用。它们的*载荷*不是追踪素材
  // ——卡片呈现的就是载荷的内容。调用本身是：停下来提问是智能体
  // 采取的一步，没有对应行的追踪会声称答案是凭空出现的。因此 ``tool_call`` 行
  // 保留，而卡片调用的其他一切（其结果载荷、其草稿预览）被丢弃，
  // 让该行位于它开启的卡片上方。
  // 两个 id 字段都收集，因为两侧对调用的命名不同：派发的结果携带
  // ``tool_call_id``，而追踪按 ``call_id`` 对行分组，一个事件拥有哪一个
  // 取决于供应商。
  const cardCallIds = new Set<string>();
  for (const event of events) {
    if (!producesCard(event)) continue;
    for (const id of callIdsOf(event)) cardCallIds.add(id);
  }

  const ensureTextSegment = () => {
    // Text resuming closes the run of work above it, so the next tool call
    // opens a region of its own below this paragraph rather than joining the
    // one the reader has already scrolled past.
    pendingTraceIdx = null;
    if (pendingTextIdx === null) {
      pendingTextIdx = segments.length;
      segments.push({ kind: "text", text: "", key: `t${seq++}` });
    }
    return pendingTextIdx;
  };

  /** 将一条追踪事件收集进文本下方当前打开的区域。 */
  const appendTraceEvent = (event: StreamEvent) => {
    if (producesCard(event)) return;
    if (
      event.type !== "tool_call" &&
      callIdsOf(event).some((id) => cardCallIds.has(id))
    ) {
      return;
    }
    // 该事件在答案中的位置（若其有记录）。实时轮次不记录——
    // 它的文本随传输线自带，会自行分隔各区域。重新加载的轮次完全没有
    // 文本事件，因此这个标记是唯一还能说明某行原本属于哪个段落的东西。
    const raw = ((event.metadata ?? {}) as Record<string, unknown>)
      .assistant_content_offset;
    const offset = typeof raw === "number" ? raw : null;
    if (pendingTraceIdx !== null && offset !== null) {
      const open = answerOffsets.get(pendingTraceIdx);
      // 在答案不同位置发起的两次调用是两段工作，中间隔着文字，
      // 即使预览丢弃了那些文字。没有这一步它们会折叠成一个块，
      // 重新加载的轮次就不再像读者当初看到的样子。
      if (open !== undefined && open !== offset) pendingTraceIdx = null;
    }
    if (pendingTraceIdx === null) {
      // 工作开始即关闭其上方段落，使下一轮写的内容落在这个区域
      // *下方*的新段中，而不是追加到读者已经看过的文本后面。
      pendingTextIdx = null;
      pendingTraceIdx = segments.length;
      segments.push({ kind: "trace", events: [], key: `r${seq++}` });
    }
    const seg = segments[pendingTraceIdx];
    if (seg.kind === "trace") seg.events.push(event);
    // 从区域内第一个带有位置标记的事件读取——区域常以状态标记开启，
    // 而状态标记不带位置。
    if (offset !== null && !answerOffsets.has(pendingTraceIdx)) {
      answerOffsets.set(pendingTraceIdx, offset);
    }
  };

  for (const event of events) {
    if (shouldAppendEventContent(event)) {
      const callId = ((event.metadata ?? {}) as { call_id?: string }).call_id;
      // 将到答案文本的过渡与前面的推理追踪保存在一起，
      // 使其能在整个模型调用结束前折叠。只需第一个增量；
      // 后续答案增量仍留在文本中。
      if (pendingTraceIdx !== null && callId) {
        const trace = segments[pendingTraceIdx];
        if (
          trace.kind === "trace" &&
          trace.events.some(
            (entry) =>
              entry.type === "thinking" && entry.metadata?.call_id === callId,
          )
        ) {
          trace.events.push(event);
        }
      }
      const idx = ensureTextSegment();
      const seg = segments[idx];
      if (seg.kind === "text") {
        segments[idx] = { ...seg, text: seg.text + event.content };
      }
      continue;
    }
    const meta = (event.metadata ?? {}) as Record<string, unknown>;
    if (event.type === "tool_result") {
      const posed = readPosedQuestion(event);
      if (posed) {
        const cardKey = `mastery:${posed.questionId}`;
        if (seenAskUserCards.has(cardKey)) continue;
        seenAskUserCards.add(cardKey);
        // 与下方卡片的记账方式相同：关闭文本与追踪段，
        // 使本轮剩余文字从卡片下方全新开始。
        pendingTextIdx = null;
        pendingTraceIdx = null;
        const masteryIdx = segments.length;
        segments.push({
          kind: "mastery_question",
          question: posed,
          toolCallId:
            (event as { tool_call_id?: string }).tool_call_id ??
            (typeof meta.tool_call_id === "string" ? meta.tool_call_id : null),
          key: `m${seq++}`,
        });
        if (typeof meta.assistant_content_offset === "number") {
          answerOffsets.set(masteryIdx, meta.assistant_content_offset);
        }
        continue;
      }
      const presentedPages = presentedPagesOfToolResult(event);
      if (presentedPages.length > 0) {
        // 该调用仍保留为一行演算；它展示的页面是一张卡片，
        // 放置在该调用自身在答案中的位置。
        appendTraceEvent(event);
        const callOffset =
          typeof meta.assistant_content_offset === "number"
            ? meta.assistant_content_offset
            : pendingTraceIdx !== null
              ? answerOffsets.get(pendingTraceIdx)
              : undefined;
        pendingTextIdx = null;
        pendingTraceIdx = null;
        const viewIdx = segments.length;
        segments.push({
          kind: "source_view",
          pages: presentedPages,
          toolCallId:
            (event as { tool_call_id?: string }).tool_call_id ??
            (typeof meta.tool_call_id === "string" ? meta.tool_call_id : null),
          key: `s${seq++}`,
        });
        if (callOffset !== undefined) answerOffsets.set(viewIdx, callOffset);
        continue;
      }
      const toolMetadata = meta.tool_metadata;
      const askUser =
        toolMetadata && typeof toolMetadata === "object"
          ? (toolMetadata as Record<string, unknown>).ask_user
          : null;
      const normalised = normaliseAskUserPayload(askUser);
      if (!normalised) {
        // 其他任何工具的结果都是该区域的追踪素材。
        appendTraceEvent(event);
        continue;
      }
      const toolCallId =
        (event as { tool_call_id?: string }).tool_call_id ??
        (typeof meta.tool_call_id === "string" ? meta.tool_call_id : null);
      const cardKey = toolCallId
        ? `call:${toolCallId}`
        : `payload:${JSON.stringify(normalised)}`;
      if (seenAskUserCards.has(cardKey)) continue;
      seenAskUserCards.add(cardKey);
      // 关闭当前文本与追踪段，使恢复的轮次输出的内容在该卡片下方
      // 以全新分段开始。
      pendingTextIdx = null;
      pendingTraceIdx = null;
      // 该调用在流式期间已被预览：就地提升那张卡片，而不是再追加一张。
      // 保持分段的 key 让已渲染的卡片保持挂载，
      // 使已选选项状态和滚动位置在从预览到可作答的替换中得以保留。
      const callKey = askUserCallKey(toolCallId);
      const draftIdx: number =
        (callKey !== null ? draftsByCall.get(callKey) : undefined) ??
        anonymousDraftIdx ??
        -1;
      const draftSegment = draftIdx >= 0 ? segments[draftIdx] : null;
      if (draftSegment && draftSegment.kind === "ask_user") {
        segments[draftIdx] = {
          ...draftSegment,
          data: { payload: normalised, answers: null, resolved: false },
          toolCallId,
        };
        if (callKey !== null) draftsByCall.delete(callKey);
        if (draftIdx === anonymousDraftIdx) anonymousDraftIdx = null;
        if (toolCallId) byToolCall.set(toolCallId, draftIdx);
        if (typeof meta.assistant_content_offset === "number") {
          answerOffsets.set(draftIdx, meta.assistant_content_offset);
        }
        continue;
      }
      const idx = segments.length;
      segments.push({
        kind: "ask_user",
        data: { payload: normalised, answers: null, resolved: false },
        toolCallId,
        key: `a${seq++}`,
      });
      if (toolCallId) byToolCall.set(toolCallId, idx);
      if (typeof meta.assistant_content_offset === "number") {
        answerOffsets.set(idx, meta.assistant_content_offset);
      }
      continue;
    }
    const draft = readAskUserDraft(event);
    if (draft) {
      const existingIdx =
        (draft.callKey !== null
          ? draftsByCall.get(draft.callKey)
          : undefined) ??
        (draft.callKey === null ? (anonymousDraftIdx ?? undefined) : undefined);
      if (existingIdx !== undefined) {
        const existing = segments[existingIdx];
        if (existing.kind === "ask_user") {
          segments[existingIdx] = {
            ...existing,
            data: {
              payload: draft.payload,
              answers: null,
              resolved: false,
              streaming: true,
            },
          };
        }
        continue;
      }
      pendingTextIdx = null;
      // 特意保持追踪区域打开：属于本次调用的事件还在流的前方，
      // 它们读起来是产生这个问题的过程——在问题上方，而非下方。
      const idx = segments.length;
      segments.push({
        kind: "ask_user",
        data: {
          payload: draft.payload,
          answers: null,
          resolved: false,
          streaming: true,
        },
        toolCallId: draft.callKey,
        key: `a${seq++}`,
      });
      if (draft.callKey !== null) draftsByCall.set(draft.callKey, idx);
      else anonymousDraftIdx = idx;
      continue;
    }
    if (event.type === "progress" && meta.ask_user_resolved) {
      const replyToolCallId =
        typeof meta.ask_user_tool_call_id === "string"
          ? meta.ask_user_tool_call_id
          : null;
      // 按 tool_call_id 匹配；若解决方未回传 id，
      // 则回退到最近的未解决 ask_user 分段。
      let targetIdx =
        replyToolCallId !== null ? (byToolCall.get(replyToolCallId) ?? -1) : -1;
      if (targetIdx < 0) {
        for (let i = segments.length - 1; i >= 0; i--) {
          const s = segments[i];
          if (s.kind === "ask_user" && !s.data.resolved) {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx < 0) continue;
      const target = segments[targetIdx];
      if (target.kind !== "ask_user") continue;
      if (typeof meta.assistant_content_offset === "number") {
        answerOffsets.set(targetIdx, meta.assistant_content_offset);
      }
      const answersRaw = Array.isArray(meta.answers)
        ? (meta.answers as unknown[])
        : [];
      const answers: AskUserAnswer[] = answersRaw
        .map((entry) => {
          if (!entry || typeof entry !== "object") return null;
          const obj = entry as Record<string, unknown>;
          const qid = String(obj.questionId || obj.id || "").trim();
          if (!qid) return null;
          return { questionId: qid, text: String(obj.text || "") };
        })
        .filter((a): a is AskUserAnswer => a !== null);
      const replyText =
        typeof meta.reply_preview === "string"
          ? (meta.reply_preview as string)
          : "";
      const finalAnswers =
        answers.length > 0
          ? answers
          : target.data.payload.questions.length > 0
            ? [
                {
                  questionId: target.data.payload.questions[0].id,
                  text: replyText || "",
                },
              ]
            : [];
      segments[targetIdx] = {
        ...target,
        data: {
          payload: target.data.payload,
          answers: finalAnswers,
          resolved: true,
        },
      };
      // 解决结果属于卡片，而不是其下方的追踪。
      continue;
    }
    const said = readUserInputs(event);
    if (said) {
      if (said.length === 0) continue;
      // 轮次接下来写的内容是对它的回答，因此从其下方全新开始。
      pendingTextIdx = null;
      pendingTraceIdx = null;
      if (typeof meta.assistant_content_offset === "number") {
        answerOffsets.set(segments.length, meta.assistant_content_offset);
      }
      segments.push({ kind: "user_input", messages: said, key: `u${seq++}` });
      continue;
    }
    appendTraceEvent(event);
  }

  // 在正文围绕剩余内容排版之前，有两种分段会被丢弃，
  // 因为事后移除分段会让它切开的文本留在两个段落之间、中间空无一物：
  //
  //  - 没有值得展示为一行的内容的区域。区域由一轮的状态标记开启，
  //    而状态标记本身只是记账，不是要展示的东西；
  //  - 轮次已结束后仍标记为流式中的预览。它从未成为派发调用
  //    （并行的重复 ask_user、参数被守卫拒绝），因此它背后没有可回答的内容。
  //
  // 丢弃任意一种都会移动 ``answerOffsets`` 的键，因此偏移量要随之重建。
  const kept: MessageSegment[] = [];
  const keptOffsets = new Map<number, number>();
  segments.forEach((segment, idx) => {
    if (segment.kind === "trace" && !hasRenderableCallTrace(segment.events)) {
      return;
    }
    if (!streaming && segment.kind === "ask_user" && segment.data.streaming) {
      return;
    }
    const offset = answerOffsets.get(idx);
    if (offset !== undefined) keptOffsets.set(kept.length, offset);
    kept.push(segment);
  });

  // 实时轮次的文本随传输线自带。已结束的轮次从完全丢弃 `content` 的
  // 事件预览中恢复，因此其正文必须依据持久化的答案重建，
  // 并围绕各行排版。
  const textFromEvents = kept.some(
    (s) => s.kind === "text" && s.text.length > 0,
  );
  const laidOut =
    !textFromEvents && answerContent
      ? layOutAnswerContent(kept, answerContent, keptOffsets)
      : kept;

  // 最后过滤空文本分段：上面的排版会创建它们，
  // 空的分段会渲染成空的 ``<AssistantResponse>``。
  return laidOut.filter((s) => s.kind !== "text" || s.text.length > 0);
}

/**
 * 将持久化的答案围绕已结束消息的各行排版。
 *
 * 重新加载的轮次没有 `content` 事件——事件预览丢弃了它们——因此
 * 正文只是一段存储的字符串，每张卡片和每段工具工作都必须放回
 * 它发生的位置。每行取上一个切点与其自身记录的偏移之间的文本；
 * 最后一个切点之后的文本跟在所有内容之后。偏移按顺序读取且永不后退，
 * 因此一个异常值无法打乱正文顺序。
 *
 * 没有记录偏移的行按类型区别放置。卡片是向读者提出的问题，
 * 因此应位于此前所有文字之下。一段工具工作——或学习者轮中发送的消息——
 * 不值得把整个答案推到其上方，因此保持其在序列中的位置。
 */
function layOutAnswerContent(
  segments: MessageSegment[],
  answerContent: string,
  answerOffsets: Map<number, number>,
): MessageSegment[] {
  const laidOut: MessageSegment[] = [];
  let cursor = 0;
  let textKey = 0;
  const pushText = (end: number) => {
    if (end <= cursor) return;
    laidOut.push({
      kind: "text",
      text: answerContent.slice(cursor, end),
      key: `c${textKey++}`,
    });
    cursor = end;
  };
  segments.forEach((segment, idx) => {
    if (segment.kind === "text") return;
    const offset = answerOffsets.get(idx);
    if (offset !== undefined) {
      pushText(snapToLineStart(answerContent, Math.max(cursor, offset)));
    } else if (segment.kind !== "trace" && segment.kind !== "user_input") {
      pushText(answerContent.length);
    }
    laidOut.push(segment);
  });
  pushText(answerContent.length);
  return laidOut;
}

/**
 * 偏移量是在流式传输的答案上测量的；存储文本此后可能多了几个字符
 * （CJK 强调修复会插入空格）。实践中卡片总是跟随段落，
 * 因此几个字符之内的行首即是想要的边界——更远的则保持原样。
 */
const OFFSET_SNAP_WINDOW = 8;

function snapToLineStart(content: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, content.length));
  if (
    clamped === 0 ||
    clamped === content.length ||
    content[clamped - 1] === "\n"
  ) {
    return clamped;
  }
  let best = clamped;
  let bestDistance = Number.POSITIVE_INFINITY;
  const lo = Math.max(1, clamped - OFFSET_SNAP_WINDOW);
  const hi = Math.min(content.length, clamped + OFFSET_SNAP_WINDOW);
  for (let i = lo; i <= hi; i += 1) {
    if (content[i - 1] !== "\n") continue;
    const distance = Math.abs(i - clamped);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  // 段落间隔是连续的换行符；切点应在所有换行之后。
  while (best < content.length && content[best] === "\n") best += 1;
  return best;
}

/**
 * 该事件是否是构建卡片所用的内容，而非追踪素材。
 *
 * 卡片渲染在消息正文中，其事件原本会在活动块中绘制的那一行
 * 等于同一步骤展示两遍——既作为读者可回答的问题，
 * 又作为引出它的文本上方一行光秃秃的"tool call"。
 */
function producesCard(event: StreamEvent): boolean {
  const meta = (event.metadata ?? {}) as Record<string, unknown>;
  if (event.type === "progress") {
    return Boolean(meta.ask_user_resolved) || readAskUserDraft(event) !== null;
  }
  if (event.type !== "tool_result") return false;
  if (readPosedQuestion(event)) return true;
  const toolMetadata = meta.tool_metadata;
  const askUser =
    toolMetadata && typeof toolMetadata === "object"
      ? (toolMetadata as Record<string, unknown>).ask_user
      : null;
  return normaliseAskUserPayload(askUser) !== null;
}

/**
 * 其追踪行仍属于消息顶部活动块的事件——既然每行现在都在工作发生的
 * 位置内联渲染，这里本应什么都不剩。保留它作为对此的诚实声明：
 * 它返回的任何内容都是正文没有覆盖到的步骤。
 *
 * 将它作为 ``AssistantActivity`` 的 ``traceEvents`` 传入（或传给裸的
 * ``TraceFlow``），确保没有任何步骤被展示两遍。
 */
export function leadingTraceEvents(
  events: StreamEvent[] | undefined,
  segments: MessageSegment[],
): StreamEvent[] {
  const claimed = new Set<StreamEvent>();
  for (const event of events ?? []) {
    if (producesCard(event)) claimed.add(event);
  }
  for (const segment of segments) {
    if (segment.kind !== "trace") continue;
    for (const event of segment.events) claimed.add(event);
  }
  return (events ?? []).filter((event) => !claimed.has(event));
}

/**
 * 在卡片绘制面向学习者的文案之前解码密集的 JSON unicode 转义。
 * Markdown 已做此事；ask_user 提示词是纯文本，
 * 曾经会泄漏 ``\\u300c...`` 字样 (#973)。
 */
function displayText(value: string): string {
  return decodeEscapedUnicodeForDisplay(value);
}

/**
 * 单个选项：v3 输出 ``{label, description}`` 对象；存储在旧会话中的
 * v2 载荷携带纯字符串。两者都规范化为对象结构。
 */
function normaliseOption(raw: unknown): AskUserOption | null {
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const label = displayText(String(o.label ?? "").trim());
    if (!label) return null;
    const description =
      typeof o.description === "string" && o.description.trim()
        ? displayText(o.description.trim())
        : null;
    return { label, description };
  }
  const label = displayText(String(raw ?? "").trim());
  return label ? { label, description: null } : null;
}

function normaliseAskUserPayload(
  raw: unknown,
  /**
   * ``allowNoQuestions`` 保留问题尚未到达的载荷。只有流式预览会传入它：
   * 引言是模型最先写出的内容，因此采纳它可以让卡片在选项还在
   * 打字输入时就先上屏。派发的调用总是至少有一个问题，
   * 没有则照旧被拒绝。
   */
  { allowNoQuestions = false }: { allowNoQuestions?: boolean } = {},
): AskUserPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  // v2/v3 结构：``{intro?, questions: [...]}``
  if (Array.isArray(obj.questions)) {
    const questions: AskUserQuestion[] = [];
    for (const item of obj.questions) {
      if (!item || typeof item !== "object") continue;
      const q = item as Record<string, unknown>;
      const prompt = displayText(String(q.prompt ?? q.question ?? "").trim());
      if (!prompt) continue;
      const optionsRaw = Array.isArray(q.options) ? q.options : [];
      questions.push({
        id: String(q.id || `q${questions.length + 1}`),
        prompt,
        header:
          typeof q.header === "string" && q.header.trim()
            ? displayText(q.header.trim())
            : null,
        multi_select: Boolean(q.multi_select ?? q.multiSelect),
        options: optionsRaw
          .map(normaliseOption)
          .filter((o): o is AskUserOption => o !== null),
        allow_free_text: q.allow_free_text === false ? false : true,
        placeholder:
          typeof q.placeholder === "string" && q.placeholder.trim()
            ? displayText((q.placeholder as string).trim())
            : null,
      });
    }
    const intro =
      typeof obj.intro === "string" && obj.intro.trim()
        ? displayText((obj.intro as string).trim())
        : null;
    if (questions.length === 0 && !(allowNoQuestions && intro)) return null;
    return { intro, questions };
  }

  // 多问题重构之前的旧版单问题结构。
  const prompt = displayText(String(obj.question ?? "").trim());
  if (!prompt) return null;
  const optionsRaw = Array.isArray(obj.options) ? obj.options : [];
  return {
    intro: null,
    questions: [
      {
        id: "q1",
        prompt,
        header: null,
        multi_select: false,
        options: optionsRaw
          .map(normaliseOption)
          .filter((o): o is AskUserOption => o !== null),
        allow_free_text: true,
        placeholder: null,
      },
    ],
  };
}

/**
 * 渲染 ``ask_user`` 卡片。
 *
 * 两种视觉模式绘制在同一外壳上——相同的圆角、边框与内边距——
 * 因此作答不会把一个面板换成另一个：问题淡为次要色，
 * 答案取而代之，卡片在消息流中的位置保持不变。当消息事件中出现
 * ``ask_user_resolved=true`` 的 ``progress`` 事件时，
 * 从 ``interactive``（智能体仍在暂停）切换到 ``resolved``（用户已提交）。
 */
export const AskUserOptions = memo(function AskUserOptions({
  data,
  onSubmit,
  collapsible,
  defaultCollapsed,
}: {
  data: AskUserCardData;
  /**
   * 提交答案。解决为 ``false`` 表示答案从未到达等待它的轮次，
   * 卡片恢复为可编辑，让学习者可以重试——
   * 不可能成功的提交不能看起来像仍在进行中。
   */
  onSubmit: (payload: {
    text?: string;
    answers?: Array<{ questionId: string; text: string }>;
  }) => void | boolean | Promise<void | boolean>;
  /** 为 true 时，已解决的问答卡片会带一个内联开关，
   * 用户可以隐藏/显示问题+答案摘要。默认关闭：
   * 一次已回答的对话只有短短两行，折叠它得不偿失。
   * 研究模式在大纲接管后打开它，为大纲编辑器腾出气泡。 */
  collapsible?: boolean;
  /** 仅在 ``collapsible`` 为 true 时生效。 */
  defaultCollapsed?: boolean;
}) {
  if (data.resolved) {
    return (
      <ResolvedAskUserCard
        payload={data.payload}
        answers={data.answers ?? []}
        collapsible={collapsible ?? false}
        defaultCollapsed={defaultCollapsed ?? false}
      />
    );
  }
  return (
    <InteractiveAskUserCard
      payload={data.payload}
      onSubmit={onSubmit}
      streaming={data.streaming ?? false}
    />
  );
});
AskUserOptions.displayName = "AskUserOptions";

// ---------- 交互模式 ----------

const InteractiveAskUserCard = memo(function InteractiveAskUserCard({
  payload,
  onSubmit,
  streaming = false,
}: {
  payload: AskUserPayload;
  onSubmit: (payload: {
    text?: string;
    answers?: Array<{ questionId: string; text: string }>;
  }) => void | boolean | Promise<void | boolean>;
  /** 模型仍在编写这张卡片；参见 ``AskUserCardData``。 */
  streaming?: boolean;
}) {
  const { t } = useTranslation();
  const totalQuestions = payload.questions.length;

  // 每个问题已选选项的标签。单选题最多一条；
  // 多选题累积已切换选中的标签。
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  // 每个问题的自由文本草稿（粘性）。在选项选择和标签页切换间保留，
  // 用户不会丢失输入的内容。
  const [customText, setCustomText] = useState<Record<string, string>>({});
  // 自由文本输入是否为某问题的主动选择。
  // 同时驱动文本域可见性与"已选中"视觉状态。
  // 在多选题上它与已选选项共存。
  const [customSelected, setCustomSelected] = useState<Record<string, boolean>>(
    {},
  );
  const [activeIdx, setActiveIdx] = useState(0);
  // 是"提交中"而非"已完成"：服务器仍可能拒绝这些答案。
  const {
    sending: submitted,
    failed: submitFailed,
    failureMessage: submitFailureMessage,
    submit,
  } = useCardSubmission(onSubmit);
  // 同一个锁，两个原因：答案在提交中，或问题尚未问完。
  // 无论如何卡片上的内容都不可改动。
  const locked = submitted || streaming;

  const activeQuestion = payload.questions[activeIdx] ?? payload.questions[0];

  // 每个问题的最终答案，由选项选择 + 自由文本派生。
  // 多选答案用 ", " 连接标签——传给后端的是同一个扁平字符串，
  // 因此 ``{text, answers}`` 提交协议保持不变。
  const answers = useMemo(() => {
    const out: Record<string, string> = {};
    for (const q of payload.questions) {
      const picked = picks[q.id] ?? [];
      const custom = customSelected[q.id]
        ? (customText[q.id] ?? "").trim()
        : "";
      if (q.multi_select) {
        const parts = [...picked];
        if (custom) parts.push(custom);
        out[q.id] = parts.join(", ");
      } else {
        out[q.id] = customSelected[q.id] ? custom : (picked[0] ?? "");
      }
    }
    return out;
  }, [payload.questions, picks, customText, customSelected]);

  const allAnswered = useMemo(
    () =>
      payload.questions.every((q) => (answers[q.id] ?? "").trim().length > 0),
    [payload.questions, answers],
  );

  /**
   * 发送指定的答案表，而不是 ``answers`` 此刻持有的内容。
   *
   * 跳过会清空当前问题并在同一次点击中提交，而 ``setState`` 那时
   * 还未生效——因此调用方传入它想要的表，
   * "已跳过"就不会带着刚被清掉的选项发出。
   */
  const submitAnswers = useCallback(
    (finalAnswers: Record<string, string>) => {
      const list: Array<{ questionId: string; text: string }> =
        payload.questions.map((q) => ({
          questionId: q.id,
          text: (finalAnswers[q.id] ?? "").trim(),
        }));
      // 始终附带扁平的 ``text`` 摘要，向后兼容任何只看 ``text`` 的
      // 旧服务端路径。
      const flat = list
        .map(({ text }) => text)
        .filter(Boolean)
        .join(" | ");
      void submit({ text: flat, answers: list });
    },
    [payload.questions, submit],
  );

  const handleSubmit = useCallback(() => {
    if (locked) return;
    submitAnswers(answers);
  }, [locked, answers, submitAnswers]);

  const pickOption = useCallback(
    (question: AskUserQuestion, label: string) => {
      const qid = question.id;
      if (question.multi_select) {
        // 切换——不自动前进；用户可以多选。
        setPicks((prev) => {
          const cur = prev[qid] ?? [];
          const next = cur.includes(label)
            ? cur.filter((l) => l !== label)
            : [...cur, label];
          return { ...prev, [qid]: next };
        });
        return;
      }
      setPicks((prev) => ({ ...prev, [qid]: [label] }));
      setCustomSelected((prev) => ({ ...prev, [qid]: false }));
      // 单选选择即回答了此问题——跳到下一个未回答的问题，
      // 流程无需额外的"下一题"点击
      // （对标 Claude Code 的 AskUserQuestion 卡片）。
      if (totalQuestions > 1) {
        for (let step = 1; step < totalQuestions; step++) {
          const j = (activeIdx + step) % totalQuestions;
          const other = payload.questions[j];
          if (other.id === qid) continue;
          if (!(answers[other.id] ?? "").trim()) {
            setActiveIdx(j);
            break;
          }
        }
      }
    },
    [totalQuestions, activeIdx, payload.questions, answers],
  );

  const selectCustom = useCallback((question: AskUserQuestion) => {
    setCustomSelected((prev) => ({ ...prev, [question.id]: true }));
    if (!question.multi_select) {
      // 单选题上与选项选择互斥。
      setPicks((prev) => ({ ...prev, [question.id]: [] }));
    }
  }, []);

  const updateCustomText = useCallback((qid: string, text: string) => {
    setCustomText((prev) => ({ ...prev, [qid]: text }));
    setCustomSelected((prev) => ({ ...prev, [qid]: true }));
  }, []);

  /**
   * 跳过屏幕上的问题。
   *
   * 在多问题卡片上这意味着"跳过这题"——转向仍未回答的问题。
   * 在最后一题（或唯一一题）上已无处可去，
   * 此时跳过会提交卡片并将该答案留空，
   * 后端将其以 ``(skipped)`` 呈现给模型。
   */
  const skipQuestion = useCallback(() => {
    if (locked || !activeQuestion) return;
    const qid = activeQuestion.id;
    setPicks((prev) => ({ ...prev, [qid]: [] }));
    setCustomSelected((prev) => ({ ...prev, [qid]: false }));
    // 跳过只会向后走。回绕到用户已跳过的问题会让卡片在两个已跳过问题间
    // 死循环、无法脱身；走到末尾意味着没有剩余问题，
    // 因此卡片提交，未回答的问题按已跳过发送。
    for (let j = activeIdx + 1; j < totalQuestions; j++) {
      if (!(answers[payload.questions[j].id] ?? "").trim()) {
        setActiveIdx(j);
        return;
      }
    }
    submitAnswers({ ...answers, [qid]: "" });
  }, [
    locked,
    activeQuestion,
    totalQuestions,
    activeIdx,
    payload.questions,
    answers,
    submitAnswers,
  ]);

  /**
   * 数字键选中带该编号的选项——徽标编号本来就是在宣告这一点。
   *
   * 绑定在 ``window`` 上，因为卡片从不是焦点元素（焦点通常在输入框），
   * 因此任何输入到字段中的内容、任何带修饰键的操作都属于焦点所在处，
   * 这里不去碰它们。
   */
  useEffect(() => {
    if (locked || !activeQuestion || activeQuestion.options.length === 0) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      const picked = Number(event.key);
      if (
        !Number.isInteger(picked) ||
        picked < 1 ||
        picked > activeQuestion.options.length
      ) {
        return;
      }
      event.preventDefault();
      pickOption(activeQuestion, activeQuestion.options[picked - 1].label);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [locked, activeQuestion, pickOption]);

  // 问题本身即卡片标题——没有图标，没有常驻说明行。
  // 引言下方的状态行只在卡片自身形态尚未表达的情况
  // （仍在编写、提交中、被拒绝）出现。
  const status = streaming
    ? t("Writing the question…")
    : submitted
      ? t("Sending your answers…")
      : submitFailed
        ? t(submitFailureMessage ?? REPLY_NOT_DELIVERED)
        : null;

  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_14px_rgba(0,0,0,0.04)]">
      {payload.intro || totalQuestions === 0 ? (
        <div className="text-[12.5px] leading-snug text-[var(--muted-foreground)]">
          {payload.intro ? (
            <InlineMarkdown content={payload.intro} />
          ) : (
            t("Please answer to continue.")
          )}
        </div>
      ) : null}
      {status ? (
        <div
          className={
            "mt-0.5 text-[11px] " +
            (submitFailed
              ? "text-[var(--destructive)]"
              : "text-[var(--muted-foreground)]")
          }
        >
          {status}
        </div>
      ) : null}

      {totalQuestions > 1 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {payload.questions.map((q, idx) => {
            const isActive = idx === activeIdx;
            const answered = (answers[q.id] ?? "").trim().length > 0;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                disabled={locked}
                className={
                  "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium transition-all " +
                  (isActive
                    ? "border-[var(--foreground)]/35 bg-[color-mix(in_srgb,var(--foreground)_5%,transparent)] text-[var(--foreground)]"
                    : "border-[var(--border)] bg-transparent text-[var(--muted-foreground)] hover:border-[var(--foreground)]/25 hover:text-[var(--foreground)]") +
                  " disabled:cursor-not-allowed disabled:opacity-60"
                }
              >
                <span
                  className={
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] " +
                    (answered
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "bg-[var(--muted)]/60 text-[var(--muted-foreground)]")
                  }
                >
                  {answered ? "✓" : idx + 1}
                </span>
                <span className="max-w-[160px] truncate">
                  {q.header || q.prompt}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {activeQuestion ? (
        <QuestionBody
          key={activeQuestion.id}
          question={activeQuestion}
          pickedLabels={picks[activeQuestion.id] ?? []}
          customDraft={customText[activeQuestion.id] ?? ""}
          customSelected={!!customSelected[activeQuestion.id]}
          locked={locked}
          spaced={
            Boolean(payload.intro) || status !== null || totalQuestions > 1
          }
          onPickOption={(label) => pickOption(activeQuestion, label)}
          onSelectCustom={() => selectCustom(activeQuestion)}
          onCustomTextChange={(text) =>
            updateCustomText(activeQuestion.id, text)
          }
        />
      ) : (
        // 目前只有引言的预览。两条次要色横条代替问题及其第一个选项，
        // 使卡片以接近最终稳定的高度在对话流中就位，
        // 而不是每到一个选项就把对话往下推。
        <div className="mt-2 flex flex-col gap-1.5" aria-hidden>
          <div className="h-4 w-2/3 animate-pulse rounded bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)]" />
          <div className="h-9 w-full animate-pulse rounded-xl bg-[color-mix(in_srgb,var(--foreground)_5%,transparent)]" />
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2">
        <div className="flex min-w-0 flex-1 items-center">
          {totalQuestions > 1 && activeIdx > 0 ? (
            <button
              type="button"
              onClick={() => setActiveIdx((idx) => Math.max(0, idx - 1))}
              disabled={locked}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-transparent px-2 py-1 text-[12px] font-medium text-[var(--foreground)] transition-colors hover:border-[var(--foreground)]/30 hover:bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={14} strokeWidth={2} />
              <span>{t("Previous question")}</span>
            </button>
          ) : (
            <div className="text-[11.5px] text-[var(--muted-foreground)]">
              {/* 只有多问题卡片才需要说明各部分如何合计；
                  单个问题用跳过控件本身就足以表达。 */}
              {streaming || totalQuestions < 2
                ? null
                : allAnswered
                  ? t("All questions answered.")
                  : t("Unanswered questions will be submitted as skipped.")}
            </div>
          )}
        </div>
        {/* 跳过与作答是同一类动作——都结束当前问题——
            因此"跳过"应位于"提交"旁边，而不是在它上方单独占一条区域。 */}
        <div className="flex shrink-0 items-center gap-1.5">
          {activeQuestion ? (
            <button
              type="button"
              onClick={skipQuestion}
              disabled={locked}
              className="rounded-md border border-[var(--border)] px-2 py-1 text-[12px] font-medium text-[var(--muted-foreground)] transition-colors hover:border-[var(--foreground)]/30 hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("Skip")}
            </button>
          ) : null}
          {totalQuestions > 1 && activeIdx < totalQuestions - 1 ? (
            <button
              type="button"
              onClick={() =>
                setActiveIdx((idx) => Math.min(totalQuestions - 1, idx + 1))
              }
              disabled={locked}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--primary)] px-2.5 py-1 text-[12px] font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>{t("Next question")}</span>
              <ChevronRight size={14} strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={locked}
              className="rounded-md bg-[var(--primary)] px-2.5 py-1 text-[12px] font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {totalQuestions > 1 ? t("Submit answers") : t("Submit")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
InteractiveAskUserCard.displayName = "InteractiveAskUserCard";

/**
 * 一个问题：其提示词、选项、自由文本行与跳过。
 *
 * 选项是行，不是方框。在带边框的卡片内为每个选项嵌套带边框的控件
 * 读起来像要填写的表单；光标经过时点亮的一行编号列表读起来像待挑选
 * 的清单——掌握度卡片已为自己立下此规则（见 ``MasteryQuestionCard``）。
 * 编号不是装饰：它是选中该行的按键。
 */
const QuestionBody = memo(function QuestionBody({
  question,
  pickedLabels,
  customDraft,
  customSelected,
  locked,
  spaced,
  onPickOption,
  onSelectCustom,
  onCustomTextChange,
}: {
  question: AskUserQuestion;
  pickedLabels: string[];
  customDraft: string;
  customSelected: boolean;
  locked: boolean;
  /** 上方渲染了内容（引言、状态、标签页），需要留出间隔。 */
  spaced: boolean;
  onPickOption: (label: string) => void;
  onSelectCustom: () => void;
  onCustomTextChange: (text: string) => void;
}) {
  const { t } = useTranslation();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (customSelected) {
      textareaRef.current?.focus();
    }
  }, [customSelected]);

  return (
    <>
      <div
        className={
          (spaced ? "mt-1.5 " : "") +
          "text-[15px] font-medium leading-snug text-[var(--foreground)]"
        }
      >
        <InlineMarkdown content={question.prompt} />
        {question.multi_select ? (
          <span className="ml-1.5 text-[11px] font-normal text-[var(--muted-foreground)]">
            {t("Select all that apply.")}
          </span>
        ) : null}
      </div>

      {question.options.length > 0 ? (
        <div className="mt-1.5 flex flex-col">
          {question.options.map((option, idx) => {
            const isPicked = question.multi_select
              ? pickedLabels.includes(option.label)
              : !customSelected && pickedLabels[0] === option.label;
            return (
              <button
                key={`${idx}-${option.label}`}
                type="button"
                onClick={() => !locked && onPickOption(option.label)}
                disabled={locked}
                aria-pressed={isPicked}
                className={
                  "group -mx-1.5 flex w-[calc(100%+0.75rem)] items-start gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors " +
                  (isPicked
                    ? "bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)]"
                    : locked
                      ? ""
                      : "hover:bg-[color-mix(in_srgb,var(--foreground)_3.5%,transparent)]") +
                  " disabled:cursor-not-allowed disabled:opacity-60"
                }
              >
                <span
                  className={
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[12px] font-semibold tabular-nums transition-colors " +
                    (isPicked
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]")
                  }
                >
                  {question.multi_select && isPicked ? "✓" : idx + 1}
                </span>
                <span className="min-w-0 flex-1 pt-0.5">
                  <span className="block text-[14px] font-medium leading-snug text-[var(--foreground)]">
                    <InlineMarkdown content={option.label} />
                  </span>
                  {option.description ? (
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--muted-foreground)]">
                      <InlineMarkdown content={option.description} />
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* 自己作答是另一种回答方式，因此它读起来像列表的最后一行——
          同样的徽标位置、同样的悬停——而不是藏在第二条分隔线后
          自成一块。 */}
      {question.allow_free_text ? (
        <div className={question.options.length > 0 ? "" : "mt-1.5"}>
          {customSelected ? (
            <div className="flex min-w-0 items-start gap-2.5 px-0 py-1">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--primary)] text-[var(--primary-foreground)]">
                <Pencil size={13} strokeWidth={2} />
              </span>
              <textarea
                ref={textareaRef}
                value={customDraft}
                onChange={(event) => onCustomTextChange(event.target.value)}
                placeholder={question.placeholder ?? t("Type your reply…")}
                rows={2}
                disabled={locked}
                className="min-h-[1.5rem] w-full resize-y bg-transparent pt-0.5 text-[14px] leading-snug text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)]/80 disabled:opacity-60"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => !locked && onSelectCustom()}
              disabled={locked}
              className="group -mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_3.5%,transparent)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]">
                <Pencil size={13} strokeWidth={2} />
              </span>
              <span className="truncate text-[14px] text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]">
                {customDraft.trim()
                  ? t("Other: {{text}}", { text: customDraft.trim() })
                  : t("Something else…")}
              </span>
            </button>
          )}
        </div>
      ) : null}
    </>
  );
});
QuestionBody.displayName = "QuestionBody";

// ---------- resolved（只读）模式 ----------

const ResolvedAskUserCard = memo(function ResolvedAskUserCard({
  payload,
  answers,
  collapsible,
  defaultCollapsed,
}: {
  payload: AskUserPayload;
  answers: AskUserAnswer[];
  collapsible: boolean;
  defaultCollapsed: boolean;
}) {
  const { t } = useTranslation();
  // null 表示"跟随 defaultCollapsed"；用户切换之后，
  // 其明确选择在研究进度重渲染时保持不变。
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const collapsed = collapsible ? (manualCollapsed ?? defaultCollapsed) : false;

  const toggleCollapsed = useCallback(() => {
    setManualCollapsed((current) => !(current ?? defaultCollapsed));
  }, [defaultCollapsed]);

  const byId = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of answers) map.set(a.questionId, a.text);
    return map;
  }, [answers]);

  const answeredCount = useMemo(() => {
    let n = 0;
    for (const q of payload.questions) {
      if ((byId.get(q.id) ?? "").trim().length > 0) n += 1;
    }
    return n;
  }, [payload.questions, byId]);

  // 与它所替换的问题卡片同一外壳（见 ``AskUserOptions``）：
  // 问题降为次要色，答案占据前景，不再添加任何东西——
  // 已回答的对话是历史，不是面板。``collapsible``
  // 只有研究模式使用：它需要把气泡还给大纲编辑器，
  // 因此那里的卡片保留一个可折叠的标题行。
  return (
    <div
      data-testid="ask-user-answers"
      className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_14px_rgba(0,0,0,0.04)]"
    >
      {collapsible ? (
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          className={`-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_3.5%,transparent)] ${
            collapsed ? "" : "mb-2"
          }`}
        >
          <ChevronDown
            size={12}
            className={`shrink-0 text-[var(--muted-foreground)]/50 transition-transform ${
              collapsed ? "-rotate-90" : ""
            }`}
          />
          <span className="text-[12.5px] font-medium text-[var(--muted-foreground)]">
            {t("Your answers")}
          </span>
          {collapsed && (
            <span className="text-[11px] text-[var(--muted-foreground)]/45">
              · {answeredCount}/{payload.questions.length} {t("answered")}
            </span>
          )}
        </button>
      ) : null}
      {!collapsed && (
        <div className="space-y-2">
          {payload.questions.map((q) => {
            const value = (byId.get(q.id) ?? "").trim();
            return (
              <div key={q.id} className="space-y-0.5">
                <div className="text-[12.5px] leading-snug text-[var(--muted-foreground)]">
                  <InlineMarkdown content={q.prompt} />
                </div>
                <div className="text-[14px] font-medium leading-snug text-[var(--foreground)]">
                  {value ? (
                    <InlineMarkdown content={value} />
                  ) : (
                    <span className="font-normal italic text-[var(--muted-foreground)]/70">
                      {t("(skipped)")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
ResolvedAskUserCard.displayName = "ResolvedAskUserCard";
