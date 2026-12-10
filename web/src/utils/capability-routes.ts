import { LEARNING_HUB } from "@/utils/learning-routes";
/**
 * 功能所依赖的模型能力。自多用户版本发布起，唯一可按用户授予的模型能力
 * 是 LLM——embedding/搜索属于共享的管理员基础设施，从不按用户门控。
 */
export type Capability = "llm";

/**
 * 将工作区功能路由映射到其正常运作所需模型能力的唯一事实来源。
 * 不在此列表中的功能不需要按用户的模型，始终可用
 * （知识、空间、记忆、笔记本、设置等）。
 *
 * 侧边栏（用于锁定导航项）和路由级 CapabilityGate（用于锁定页面本身）
 * 都从这里读取，因此新增一个受门控的功能只需声明一次。
 */
export const ROUTE_CAPABILITIES: ReadonlyArray<{
  prefix: string;
  capability: Capability;
}> = [
  { prefix: "/chat", capability: "llm" },
  { prefix: "/co-writer", capability: "llm" },
  { prefix: LEARNING_HUB, capability: "llm" },
];

/**
 * 返回 pathname 所需的能力，不需要时返回 null。
 * 以路径段边界进行匹配（精确匹配，或前缀后跟 "/"），这样像 "/booket"
 * 这样的兄弟路由永远不会被 BOOKS_HOME 前缀吞掉。
 */
export function capabilityForPath(pathname: string): Capability | null {
  const match = ROUTE_CAPABILITIES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`),
  );
  return match ? match.capability : null;
}

/**
 * 面向用户的能力描述短语，用于"请联系管理员"的文案。
 * 保留为纯英文键，以便 react-i18next 之后再翻译。
 */
export const CAPABILITY_LABEL: Record<Capability, string> = {
  llm: "an LLM model",
};
