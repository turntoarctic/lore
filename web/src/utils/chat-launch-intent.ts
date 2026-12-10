/**
 * `/chat` 启动 URL 契约——两端共用，集中一处。
 *
 * 能力快捷方式可以带查询参数打开 `/chat`，在学习者输入之前就配置好
 * 输入框。
 *
 * 解析刻意不依赖任何东西：工具名原样返回，由调用方对照自己的工具注册表
 * 进行校验。
 */

/** 由打开 `/chat` 的 URL 请求的输入框配置。 */
export interface ChatLaunchIntent {
  /** 要激活的能力。`""` 表示普通聊天；`null` 表示未指定。 */
  capability: string | null;
  /** 原始 `tool` 值——由调用方对照其注册表过滤。 */
  tools: string[];
}

const EMPTY_INTENT: ChatLaunchIntent = {
  capability: null,
  tools: [],
};

/** 从 `location.search` 字符串中读取启动意图。 */
export function readChatLaunchIntent(search: string): ChatLaunchIntent {
  if (!search) return { ...EMPTY_INTENT };
  const params = new URLSearchParams(search);
  const capability = params.get("capability");
  return {
    capability: capability === null ? null : capability.trim(),
    tools: params.getAll("tool").map((tool) => tool.trim()),
  };
}
