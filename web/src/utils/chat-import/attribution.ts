/**
 * 把导入的会话（保存在后端）映射回拥有它们的客户端智能体。智能体的身份
 * 存放在 IndexedDB 中，因此空间管理页和聊天引用选择器都通过这里来判定
 * 哪些会话属于哪个命名智能体。
 */

import type { SessionSummary } from "@/utils/session-api";
import type { ImportAgent } from "./agent-store";
import { epochMsToISODate } from "./shared";
import type { AgentScope, ImportSource } from "./types";

export interface SessionImportMeta {
  source: ImportSource;
  sourceCwd: string;
  agentId?: string;
}

export function readImportMeta(
  session: SessionSummary,
): SessionImportMeta | null {
  const imp = (
    session.preferences as
      | { import?: { source?: string; source_cwd?: string; agent_id?: string } }
      | undefined
  )?.import;
  const src = imp?.source;
  if (src !== "claude_code" && src !== "codex") return null;
  return {
    source: src,
    sourceCwd: imp?.source_cwd ?? "",
    agentId: imp?.agent_id || undefined,
  };
}

/** 用于范围归属判断：会话属于哪种选择单元。 */
export function sessionUnitKey(
  source: ImportSource,
  meta: SessionImportMeta,
  createdAtSec: number,
): string {
  return source === "codex"
    ? epochMsToISODate(createdAtSec * 1000)
    : meta.sourceCwd;
}

export function scopeContainsSession(
  scope: AgentScope,
  meta: SessionImportMeta,
  createdAtSec: number,
): boolean {
  if (scope.kind === "all") return true;
  if (scope.kind === "projects") return scope.cwds.includes(meta.sourceCwd);
  return scope.days.includes(epochMsToISODate(createdAtSec * 1000));
}

/**
 * 把每个导入会话恰好分配给一个智能体：存在显式 `agent_id` 时用它，
 * 否则按来源 + 范围归属。该回退逻辑负责重新挂接在智能体模型之前导入的
 * 会话，以及迁移来的旧版智能体（其范围为 `all`）。返回 sessionId →
 * agentId；未匹配的映射为 null。
 */
export function assignSessionsToAgents(
  sessions: SessionSummary[],
  agents: ImportAgent[],
): Map<string, string | null> {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const out = new Map<string, string | null>();
  for (const session of sessions) {
    const sid = session.session_id || session.id;
    const meta = readImportMeta(session);
    if (!meta) {
      out.set(sid, null);
      continue;
    }
    if (meta.agentId && byId.has(meta.agentId)) {
      out.set(sid, meta.agentId);
      continue;
    }
    const owner = agents.find(
      (a) =>
        a.source === meta.source &&
        scopeContainsSession(a.scope, meta, session.created_at),
    );
    out.set(sid, owner?.id ?? null);
  }
  return out;
}
