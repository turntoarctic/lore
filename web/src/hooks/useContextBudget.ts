import { useMemo } from "react";

import type { ContextBudget } from "@/widgets/chat/home/ContextBudgetChip";
import type { MessageItem } from "@/modules/chat/ChatStateAdapter";
import type { StreamEvent } from "@/modules/chat/model/protocol";

/**
 * 输入框 chip 的上下文窗口读数。
 *
 * 测量值搭载在轮次结束的 `result` 事件上，因此这里从最新到最旧遍历会话记录，
 * 取实际测量过的最新一轮。正是这个顺序使数字在新一轮流式输出时保持稳定：
 * 进行中的助手消息还没有 result 事件，遍历会落到上一轮已完成的轮次，
 * chip 只翻转一次——当新测量值到达时。
 *
 * 较旧的后端完全不发出预算信息，因此"缺失"是正常答案而非错误；
 * chip 直接不渲染。
 *
 * 它放在这里而不是主聊天工作区内，因为现在有两个界面在同类会话记录上
 * 显示同一个 chip，而这个遍历的第二份拷贝就是"窗口有多满"的第二份定义——
 * 那种定义会漂移，然后在屏幕上互相矛盾。
 */
export function readContextBudget(
  events: StreamEvent[] | undefined,
): ContextBudget | null {
  if (!events) return null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev.type !== "result") continue;
    const meta = ev.metadata?.metadata as Record<string, unknown> | undefined;
    const budget = meta?.context_budget as ContextBudget | undefined;
    if (
      budget &&
      typeof budget.window === "number" &&
      typeof budget.used_tokens === "number" &&
      Array.isArray(budget.segments)
    ) {
      return budget;
    }
  }
  return null;
}

export function useContextBudget(
  messages: readonly MessageItem[],
): ContextBudget | null {
  return useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if (message.role !== "assistant") continue;
      const budget = readContextBudget(message.events);
      if (budget) return budget;
    }
    return null;
  }, [messages]);
}
