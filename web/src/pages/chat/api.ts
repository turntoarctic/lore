/** Chat 页面 API:SSE 流式对话 + 历史会话(均挂在 /api/workspaces/{wid} 下)。 */
import type {
  ChatMeta,
  ChatRequest,
  ChatStreamHandlers,
  ConversationInfo,
  ConversationList,
  MessageInfo,
  MessageList,
  SuggestionList,
} from "../../contracts";
import i18n from "../../i18n";
import { BASE, check } from "../../lib/api-client";
import { authHeaders } from "../../lib/auth";
import { streamSse } from "../../lib/sse";

/** 流式聊天 */
export function chatStream(
  workspaceId: string,
  body: ChatRequest,
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  return streamSse(`/workspaces/${encodeURIComponent(workspaceId)}/chat`, body, handlers, signal);
}

/** Composer 工具菜单数据源:当前模型 + 可用模式 */
export async function getChatMeta(workspaceId: string): Promise<ChatMeta> {
  const res = await fetch(`${BASE}/workspaces/${encodeURIComponent(workspaceId)}/chat/meta`, {
    headers: authHeaders(),
  });
  return check<ChatMeta>(res);
}

/** 历史会话列表(最新在前,有界) */
export async function listConversations(workspaceId: string): Promise<ConversationInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/conversations`,
    { headers: authHeaders() },
  );
  return (await check<ConversationList>(res)).items;
}

/** 重命名会话(空标题回退 None) */
export async function renameConversation(
  workspaceId: string,
  conversationId: string,
  title: string,
): Promise<ConversationInfo> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ title }),
    },
  );
  return check<ConversationInfo>(res);
}

/** 删除会话及其消息(204);跨区/不存在 404 */
export async function deleteConversation(
  workspaceId: string,
  conversationId: string,
): Promise<void> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/conversations/${encodeURIComponent(conversationId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}

/** 编辑一条 user 消息(后端同时删除其后的全部消息);返回被编辑的消息,不存在/非 user 404 */
export async function editMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
  content: string,
): Promise<MessageInfo> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ content }),
    },
  );
  return check<MessageInfo>(res);
}

/** 删除一条消息及其后的全部消息(204);跨区/不存在 404 */
export async function deleteMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
): Promise<void> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}

/** 开局建议词(chat_starters 配置,未配置为空数组) */
export async function getSuggestions(workspaceId: string): Promise<string[]> {
  const res = await fetch(`${BASE}/workspaces/${encodeURIComponent(workspaceId)}/chat/suggestions`, {
    headers: authHeaders(),
  });
  return (await check<SuggestionList>(res)).items;
}

/** 恢复一条历史会话的消息(最旧在前);跨区/不存在时后端 404 */
export async function getConversationMessages(
  workspaceId: string,
  conversationId: string,
): Promise<MessageInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
    { headers: authHeaders() },
  );
  return (await check<MessageList>(res)).items;
}
