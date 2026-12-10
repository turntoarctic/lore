/** 为基于对话记录的工作区构建共享的笔记本载荷。 */

import type { MessageItem } from "@/modules/chat/ChatStateAdapter";

export interface ConversationNotebookSaveOptions {
  source: string;
  fallbackTitle: string;
  activeCapability: string | null;
  language: string;
  sessionId: string | null;
}

/**
 * 聊天、掌握度学习和沉浸式阅读都保存同一种可选中的对话记录。
 * 把载荷契约放在这里，以便在工作区上恢复该操作时不会创建出有微妙差异的
 * 笔记本记录（#1182）。
 */
export function buildConversationNotebookSave(
  messages: MessageItem[],
  options: ConversationNotebookSaveOptions,
) {
  const modalMessages = messages.map((message) => ({
    role: message.role,
    content: message.content,
    capability: message.capability,
  }));
  if (!messages.length) return { modalMessages, payload: null };

  const title =
    messages
      .find((message) => message.role === "user")
      ?.content.trim()
      .slice(0, 80) || options.fallbackTitle;

  return {
    modalMessages,
    payload: {
      recordType: "chat" as const,
      title,
      // 模态框会根据学习者选中的消息重建这两个字段。
      userQuery: "",
      output: "",
      metadata: {
        source: options.source,
        capability: options.activeCapability || options.source,
        ui_language: options.language,
        session_id: options.sessionId,
        total_message_count: messages.length,
      },
    },
  };
}
