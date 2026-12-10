/**
 * 回合导航器模型——为长对话记录回答"我在哪里问过那个？"。
 *
 * 聊天大纲是当前可见分支上每个*用户*回合一个条目，携带渲染轨道刻度及其
 * 悬停预览所需的最少信息：问题文本、它引出的回复的开头，以及用于确定
 * 刻度大小的相对权重。
 *
 * 这里的一切都是纯函数，因此导航器的行为无需 DOM 即可测试：
 * 与渲染后的对话记录唯一的耦合是 ``turnAnchorKey``，本模块与
 * ``UserMessage`` 都用它来为每个气泡确定一个稳定的 ``data-turn-key``。
 */

import type { MessageItem } from "@/modules/chat/ChatStateAdapter";
import { buildVisiblePath } from "@/utils/message-branches";

/**
 * 用户从未输入的后端落点内容（测验评分交接）。它已在 ``UserMessage`` 的
 * 气泡列表中被过滤，因此也不应获得刻度。
 */
const SYNTHETIC_USER_PREFIX = "[Quiz Performance]";

export interface ChatOutlineEntry {
  /** 与渲染后气泡上的 ``data-turn-key`` 属性匹配。 */
  key: string;
  messageId?: number;
  /** 在可见路径中的位置（``UserMessage`` 的 ``index`` prop）。 */
  index: number;
  /** 用户视角下从 1 开始的问题序号。 */
  ordinal: number;
  /** 问题文本，压平为单行。 */
  title: string;
  /** 该问题引出的助手回复的开头（没有则为 ""）。 */
  reply: string;
  capability?: string;
  /** 0..1，问题长度相对于本会话中最长问题的比例。 */
  weight: number;
  /**
   * 谁在说话。产品聊天中只有用户提问，因此该项可选并默认为 ``"user"``。
   * 伙伴群组也会把一个经过批准的伙伴间问题放到轨道上，并用不同颜色标示，
   * 让讨论的节奏——你在哪里发言、他们彼此在哪里对话——一眼可读。
   */
  tone?: "user" | "peer";
  /** 悬停预览上方的小标签（群组：谁问了谁）。 */
  badge?: string;
}

/**
 * 消息气泡的稳定 DOM 键。已持久化的行以其服务端 id 为键；
 * 乐观更新（负 id）或无 id 的行回退到其位置，只要它还在屏幕上，
 * 该位置就是稳定的。
 */
export function turnAnchorKey(
  message: Pick<MessageItem, "id">,
  index: number,
): string {
  return message.id != null ? `m${message.id}` : `i${index}`;
}

/**
 * 把 markdown 压平为一行可读的正文。
 *
 * 这是预览而非渲染器：围栏代码、图片、表格和链接目标在 300 px 卡片的
 * 12 px 字号下不携带任何信号，因此直接丢弃而不是转义。顺序很重要——
 * 块级结构先于行内结构移除，这样它们的标记不会残留为碎片。
 */
export function plainTextPreview(markdown: string, maxLength = 160): string {
  if (!markdown) return "";
  let text = markdown;
  // 块级。
  text = text.replace(/```[\s\S]*?(?:```|$)/g, " ");
  text = text.replace(/~~~[\s\S]*?(?:~~~|$)/g, " ");
  text = text.replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, " ");
  text = text.replace(/^\s{0,3}>+\s?/gm, "");
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm, "");
  // 行内。
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/<[^>\n]{1,120}>/g, " ");
  text = text.replace(/`([^`]*)`/g, "$1");
  text = text.replace(/(\*\*|__|~~)(.*?)\1/g, "$2");
  text = text.replace(/(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g, "$1");
  // 渲染器透明消费的产物/引用标注。
  text = text.replace(/\[\^[^\]]*\]/g, " ");
  text = text.replace(/\{\{[^}]*\}\}/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trimEnd()}…`;
}

/**
 * 可见分支上每个用户回合一个条目，按阅读顺序排列。
 *
 * 遍历方式与 ``ChatMessageList`` 一致：它在相同的 ``buildVisiblePath``
 * 结果上运行，因此切换编辑分支重塑轨道的方式与重塑对话记录完全一致，
 * 且索引与每个气泡收到的 ``index`` prop 对齐。
 */
export function buildChatOutline(
  messages: MessageItem[],
  selectedBranches?: Record<string, number>,
): ChatOutlineEntry[] {
  const { messages: visible } = buildVisiblePath(messages, selectedBranches);
  const entries: ChatOutlineEntry[] = [];

  for (let index = 0; index < visible.length; index += 1) {
    const msg = visible[index];
    if (msg.role !== "user") continue;
    if (msg.content.startsWith(SYNTHETIC_USER_PREFIX)) continue;
    const title = plainTextPreview(msg.content, 160);
    if (!title) continue;

    // 回复是下一个问题之前的第一行助手消息。
    // 深度研究会把一个问题拆到两个助手回合，且规划回合可能没有内容，
    // 因此需要扫描。
    let reply = "";
    for (let j = index + 1; j < visible.length; j += 1) {
      const next = visible[j];
      if (next.role === "user") break;
      if (next.role !== "assistant") continue;
      const preview = plainTextPreview(next.content, 160);
      if (preview) {
        reply = preview;
        break;
      }
    }

    entries.push({
      key: turnAnchorKey(msg, index),
      messageId: msg.id,
      index,
      ordinal: entries.length + 1,
      title,
      reply,
      capability: msg.capability,
      weight: 0,
    });
  }

  // 权重是*会话内*相对的，让轨道读起来像这段对话的指纹，
  // 而不是某种绝对刻度。平方根压缩避免一次长粘贴把其他所有刻度
  // 都压到最小值。
  const longest = entries.reduce((max, e) => Math.max(max, e.title.length), 0);
  if (longest > 0) {
    for (const entry of entries) {
      entry.weight = Math.sqrt(entry.title.length / longest);
    }
  }
  return entries;
}

/**
 * 把对话记录滚动到大纲条目代表的用户气泡。
 * 工作区外壳拥有自动滚动锁定（pin），但 DOM 查找、偏移量与可选的到达
 * 闪烁效果必须在大纲出现的任何地方保持一致。
 */
export function scrollToChatTurn(
  container: HTMLElement | null,
  key: string,
  options: { topOffset?: number; flash?: boolean } = {},
): boolean {
  const target = container?.querySelector<HTMLElement>(
    `[data-turn-key="${key}"]`,
  );
  if (!container || !target) return false;

  const offset =
    target.getBoundingClientRect().top - container.getBoundingClientRect().top;
  container.scrollTo({
    top: container.scrollTop + offset - (options.topOffset ?? 0),
    behavior: "smooth",
  });

  if (options.flash) {
    const bubble =
      target.querySelector<HTMLElement>("[data-turn-bubble]") ?? target;
    bubble.classList.remove("turn-flash");
    // 强制重排，让重复选择同一条目时动画能重新播放。
    void bubble.offsetWidth;
    bubble.classList.add("turn-flash");
    window.setTimeout(() => bubble.classList.remove("turn-flash"), 1300);
  }
  return true;
}
