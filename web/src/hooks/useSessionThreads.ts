/**
 * 从会话中打开的侧边聊天，按各自引用的消息分组。
 * 每个会话读取一次，并在会话列表变化时刷新
 * （新侧边聊天的第一轮、删除、重命名）。
 */

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  listSessionThreads,
  type SessionSummary,
} from "@/utils/session-api";
import { subscribeSessionChanges } from "@/utils/session-events";
import { groupThreadsByMessage } from "@/utils/session-threads";

const NO_THREADS: SessionSummary[] = [];

export interface SessionThreads {
  threads: SessionSummary[];
  byMessageId: ReadonlyMap<string, SessionSummary[]>;
  refresh: () => void;
}

export function useSessionThreads(
  sessionId: string | null | undefined,
  workspaceId?: string | null,
): SessionThreads {
  // 行所属的会话随行一起传递，因此切换会话时绝不会把一个聊天的
  // 侧边会话显示在另一个聊天的消息之下。
  const [state, setState] = useState<{
    sessionId: string;
    rows: SessionSummary[];
  }>({ sessionId: "", rows: NO_THREADS });
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => subscribeSessionChanges(refresh), [refresh]);

  useEffect(() => {
    if (!sessionId) return;
    const controller = new AbortController();
    listSessionThreads(sessionId, workspaceId || undefined, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setState({ sessionId, rows });
      })
      .catch(() => {
        // 无法读取侧边会话的会话就当作没有可显示的。
        if (!controller.signal.aborted) {
          setState({ sessionId, rows: NO_THREADS });
        }
      });
    return () => controller.abort();
  }, [sessionId, revision, workspaceId]);

  const rows = state.sessionId === sessionId ? state.rows : NO_THREADS;
  const byMessageId = useMemo(() => groupThreadsByMessage(rows), [rows]);

  return { threads: rows, byMessageId, refresh };
}
