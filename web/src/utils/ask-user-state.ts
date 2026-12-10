import type { StreamEvent } from "@/modules/chat/model/protocol";
import {
  MASTERY_QUESTION_KIND,
  readPosedQuestion,
} from "@/utils/mastery-question";
import { toolResultPayload } from "@/utils/tool-event";

/**
 * 当回复无法送达时展示——提出该问题的回合已经不存在
 * （最常见的原因是提问之后后端发生了重启）。
 *
 * 一段文案，三处使用：问题卡片内联渲染它，掌握度与阅读输入框以 toast
 * 形式弹出它。集中放在这里可以保证各处文案一致，并在语言文件中只保留一个键。
 */
export const REPLY_NOT_DELIVERED =
  "This question is no longer active, so your answer could not be sent. Send a new message to continue.";

/**
 * 当输入框的回复被拒绝、并被作为新消息重新发送时展示。
 *
 * 这些输入框过去会改为抛出 {@link REPLY_NOT_DELIVERED} 并停止，这会丢弃
 * 用户已输入的内容——同时又要求用户去做输入框本身拒绝做的那件事。现在它们
 * 会回退为一条普通消息，因此如实的说法是：文字被发送到了某处，只是没有
 * 发给那个问题。
 *
 * 卡片保留 {@link REPLY_NOT_DELIVERED}：它自己的“提交”确实无处发送答案，
 * 也没有可回退的输入框。
 */
export const REPLY_SENT_AS_NEW_MESSAGE =
  "That question is no longer waiting for an answer, so this was sent as a new message.";

type MessageWithEvents = {
  events?: StreamEvent[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function eventBelongsToTurn(
  event: StreamEvent,
  turnId?: string | null,
): boolean {
  if (!turnId) return true;
  return !event.turn_id || event.turn_id === turnId;
}

function askUserPayloadFrom(
  event: StreamEvent,
): Record<string, unknown> | null {
  return asRecord(toolResultPayload(event.metadata, "ask_user"));
}

/**
 * 在掌握度问题拥有自己的事件键之前提出的掌握度卡片：它通过 `ask_user`
 * 通道到达，并带有 `kind` 标记。
 *
 * 它不能被视为一个仍在生效的暂停。`mastery_quiz` 会结束自己的回合，而回答
 * 会开启下一个回合（见 `MasteryStudy` 的 `answerMasteryQuestion`），因此
 * 不会有 `ask_user_resolved` 到达——若把它当作暂停，会让所有输入框永远
 * 认为学习者还欠着一个同回合回复，从而把下一条消息（包括对材料的提问）
 * 路由到一个已经结束的回合的 `submit_user_reply` 上。后端会拒绝它，学习者
 * 会看到“该问题已不再有效”。
 *
 * 现在提出的卡片根本不会进入这段代码：它们不是 `ask_user` 载荷。
 */
function isLegacyMasteryCard(payload: Record<string, unknown>): boolean {
  return payload.kind === MASTERY_QUESTION_KIND;
}

function askUserToolCallId(event: StreamEvent): string {
  const meta = asRecord(event.metadata);
  return typeof meta?.tool_call_id === "string" ? meta.tool_call_id.trim() : "";
}

function pendingCards(
  events: StreamEvent[] | undefined,
  turnId: string | null | undefined,
  includeMastery: boolean,
): Set<string> {
  const pending = new Set<string>();
  let anonymousCount = 0;

  for (const event of events ?? []) {
    if (!eventBelongsToTurn(event, turnId)) continue;
    const meta = asRecord(event.metadata);

    if (event.type === "tool_result") {
      const posed = readPosedQuestion(event);
      if (posed) {
        // 已提出的问题等待的是学习者，而不是这个回合。
        if (includeMastery) pending.add(`mastery:${posed.questionId}`);
        continue;
      }
      const payload = askUserPayloadFrom(event);
      if (payload && (includeMastery || !isLegacyMasteryCard(payload))) {
        const toolCallId = askUserToolCallId(event);
        pending.add(
          toolCallId ? `id:${toolCallId}` : `anon:${anonymousCount++}`,
        );
      }
      continue;
    }

    if (event.type === "progress" && meta?.ask_user_resolved === true) {
      const resolvedId =
        typeof meta.ask_user_tool_call_id === "string"
          ? meta.ask_user_tool_call_id.trim()
          : "";
      if (resolvedId) {
        pending.delete(`id:${resolvedId}`);
      } else {
        pending.clear();
      }
    }
  }

  return pending;
}

/**
 * 当流中存在尚未发出对应 ask_user_resolved progress 事件的 ask_user 卡片时
 * 返回 true。
 *
 * 这就是“暂停”问题：该回合是否已停驻，正在等待属于它的回复？
 * 掌握度卡片被排除在外——见 `isLegacyMasteryCard`。
 */
export function hasPendingAskUser(
  events: StreamEvent[] | undefined,
  turnId?: string | null,
): boolean {
  return pendingCards(events, turnId, false).size > 0;
}

export function hasPendingAskUserInMessages(
  messages: MessageWithEvents[],
  turnId?: string | null,
): boolean {
  return messages.some((message) => hasPendingAskUser(message.events, turnId));
}

/** 用于区分“重试”与“稍后提出了答案相同的新问题”（#1648）。 */
export function pendingAskUserKeyInMessages(
  messages: MessageWithEvents[],
  turnId?: string | null,
): string {
  return JSON.stringify(messages
    .map((message) => [...pendingCards(message.events, turnId, false)])
    .filter((keys) => keys.length > 0));
}

/**
 * 当*任何*卡片仍在等待用户时返回 true——处于暂停状态的 `ask_user`，
 * 或已结束自己回合的掌握度问题。
 *
 * 适用于只关心“屏幕上是否有东西需要用户注意”（例如保持其滚动可见）的
 * 界面，而不适用于决定用户下一条消息发送去向的逻辑。
 */
export function hasPendingUserCard(
  events: StreamEvent[] | undefined,
  turnId?: string | null,
): boolean {
  return pendingCards(events, turnId, true).size > 0;
}
