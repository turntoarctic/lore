import { useCallback, useEffect, useState } from "react";

import {
  getSessionOrganization,
  type SessionSummary,
} from "@/utils/session-api";

/** 会话菜单读取的会话组织字段；列表行和写入返回的详情都携带它们。 */
export type SessionOrganization = Pick<
  SessionSummary,
  "session_id" | "title" | "preferences" | "status" | "content_workspace_id"
>;
import { subscribeSessionChanges } from "@/utils/session-events";

/**
 * 当前打开会话自身的组织信息——置顶、归档、归类——读取时不带其会话记录，
 * 并在会话列表变化时重新拉取，使聊天头部与从侧栏做出的修改保持一致
 * （侧栏监听同一事件，因此从头部做出的修改也会同步到它）。
 */
export function useSessionOrganization(
  sessionId: string | null,
  workspaceId: string,
): {
  row: SessionOrganization | null;
  apply: (row: SessionOrganization) => void;
} {
  const [state, setState] = useState<{
    id: string;
    row: SessionOrganization;
  } | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(
    () => subscribeSessionChanges(() => setRevision((value) => value + 1)),
    [],
  );

  useEffect(() => {
    if (!sessionId) return;
    const controller = new AbortController();
    getSessionOrganization(sessionId, workspaceId, controller.signal)
      .then((row) => setState({ id: sessionId, row }))
      .catch(() => {
        /* a deleted or unreadable conversation keeps the last known state */
      });
    return () => controller.abort();
  }, [revision, sessionId, workspaceId]);

  const apply = useCallback(
    (row: SessionOrganization) => {
      if (sessionId) setState({ id: sessionId, row });
    },
    [sessionId],
  );

  return { row: state?.id === sessionId ? state.row : null, apply };
}
