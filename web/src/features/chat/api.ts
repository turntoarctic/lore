/** Chat feature API：SSE 流式对话（/api/chat）。 */
import type {
  ChatEvent,
  ChatRequest,
  ChatStreamHandlers,
  ResearchRequest,
} from "../../contracts";
import { BASE } from "../../lib/api-client";

/** 解析单个 SSE 块中所有 "data: " 行并按类型分发 */
function emitBlock(block: string, handlers: ChatStreamHandlers): void {
  for (const line of block.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const raw: unknown = JSON.parse(line.slice(6));
      if (typeof raw !== "object" || raw === null) continue;
      const event = raw as ChatEvent;
      switch (event.type) {
        case "token":
          handlers.onToken?.(event.content);
          break;
        case "tool_call":
          handlers.onToolCall?.(event.name, event.args);
          break;
        case "tool_result":
          handlers.onToolResult?.(event.name, event.content);
          break;
        case "citations":
          handlers.onCitations?.(event.sources);
          break;
        case "done":
          handlers.onDone?.(event.conversation_id, event.message_id);
          break;
        case "error":
          handlers.onError?.(event.detail);
          break;
      }
    } catch {
      // 跳过无法解析的坏块
    }
  }
}

/**
 * 发起 SSE 流式请求（POST + body），逐块读取 response.body 并按空行分帧分发事件。
 * 通过 signal 支持中断（AbortController）。
 */
export async function streamSse(
  path: string,
  body: unknown,
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`请求失败: HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) emitBlock(block, handlers);
    }
    buffer += decoder.decode();
    if (buffer.trim()) emitBlock(buffer, handlers);
  } finally {
    reader.releaseLock();
  }
}

/** 流式聊天 */
export function chatStream(
  body: ChatRequest,
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  return streamSse("/chat", body, handlers, signal);
}

/** 流式研究（deep research agent，多轮检索后综合引用报告） */
export function researchStream(
  body: ResearchRequest,
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  return streamSse("/research", body, handlers, signal);
}
