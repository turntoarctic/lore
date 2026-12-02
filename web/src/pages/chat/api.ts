/** Chat 页面 API：SSE 流式对话（/api/chat）。 */
import type { ChatRequest, ChatStreamHandlers } from "../../contracts";
import { streamSse } from "../../lib/sse";

/** 流式聊天 */
export function chatStream(
  body: ChatRequest,
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  return streamSse("/chat", body, handlers, signal);
}
