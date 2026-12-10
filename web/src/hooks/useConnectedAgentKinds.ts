import { useEffect, useState } from "react";
import { listSubagentConnections } from "@/utils/subagents-api";

/**
 * 共享的、按需拉取的 `connection name → backend kind` 映射表，用于已连接的
 * 子智能体。在只知道知识库名称的地方（例如已发送消息的引用 chip），
 * 用它为选中的智能体（`type: subagent` 的知识库）标注真实的品牌图标，
 * 而不是通用的知识库图标。
 *
 * 在模块级缓存，因此所有使用方只会拉取一次；加载完成前返回 `{}`，
 * 调用方可以平滑降级为默认图标。
 */
let cache: Record<string, string> | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<(map: Record<string, string>) => void>();

function ensureLoaded(): void {
  if (cache || inflight) return;
  inflight = listSubagentConnections()
    .then((conns) => {
      cache = Object.fromEntries(conns.map((c) => [c.name, c.agent_kind]));
      for (const l of listeners) l(cache);
    })
    .catch(() => {
      cache = {};
    })
    .finally(() => {
      inflight = null;
    });
}

export function useConnectedAgentKinds(): Record<string, string> {
  const [map, setMap] = useState<Record<string, string>>(() => cache ?? {});
  useEffect(() => {
    listeners.add(setMap);
    if (cache) {
      // 在我们的渲染与该 effect 之间已被其他使用方加载——在 effect 主体之外
      // 交付（避免同步的 setState-in-effect）。
      const loaded = cache;
      queueMicrotask(() => setMap(loaded));
    } else {
      ensureLoaded();
    }
    return () => {
      listeners.delete(setMap);
    };
  }, []);
  return map;
}
