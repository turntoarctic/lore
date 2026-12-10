import { useCallback, useEffect, useRef, useState } from "react";

import { fetchProgressEvents, type MasteryEvent } from "@/utils/learning-api";
import {
  MasteryTopicSocket,
  type MasterySocketEnvelope,
} from "@/utils/mastery-ws";

export type MasteryConnectionState = "connecting" | "live" | "offline";

interface SocketStatus {
  pathId: string | null;
  connection: MasteryConnectionState;
  error: string | null;
}

export interface MasteryPathActivity {
  events: MasteryEvent[];
  revision: number;
  /** 同修订号信号的变更，例如新绑定的会话。 */
  signal: number;
  connection: MasteryConnectionState;
  error: string | null;
  /** 立即从持久化存储对账。 */
  refresh: () => void;
}

/** 数据流带有其路径标记，因此切换路由时绝不会闪现历史。 */
export interface ActivityFeed {
  pathId: string | null;
  events: MasteryEvent[];
  revision: number;
  signal: number;
}

export const EMPTY_FEED: ActivityFeed = {
  pathId: null,
  events: [],
  revision: 0,
  signal: 0,
};

function eventIdentity(event: MasteryEvent): string {
  return event.id
    ? `id:${event.id}`
    : [
        event.revision,
        event.event_type,
        event.session_id,
        event.turn_id,
        event.created_at,
      ].join(":");
}

/** 将持久化事件合并为每个主题一份有序、无重复的数据流。 */
export function mergeEventBatch(
  previous: ActivityFeed,
  pathId: string,
  since: number,
  batch: MasteryEvent[],
  headRevision?: number,
): ActivityFeed {
  if (batch.length === 0 && headRevision === undefined) return previous;
  const continues = since > 0 && previous.pathId === pathId;
  const candidates = continues ? [...previous.events, ...batch] : batch;
  const seen = new Set<string>();
  const events = candidates
    .filter((event) => {
      const identity = eventIdentity(event);
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    })
    .sort(
      (left, right) => left.revision - right.revision || left.id - right.id,
    );
  const revision = Math.max(
    continues ? previous.revision : 0,
    latestRevision(since, events),
    headRevision ?? 0,
  );

  if (
    previous.pathId === pathId &&
    previous.events.length === events.length &&
    previous.events.every((event, index) => event === events[index]) &&
    previous.revision === revision
  ) {
    return previous;
  }
  return {
    pathId,
    events,
    revision,
    signal: previous.pathId === pathId ? previous.signal : 0,
  };
}

export function mergeSocketEnvelope(
  previous: ActivityFeed,
  pathId: string,
  envelope: MasterySocketEnvelope,
): ActivityFeed {
  const since = previous.pathId === pathId ? previous.revision : 0;
  const merged = mergeEventBatch(
    previous,
    pathId,
    since,
    envelope.events,
    envelope.revision,
  );
  return {
    ...merged,
    // 会话绑定是已提交的产品状态，但不改写学习聚合数据。
    // 保留独立的 signal，使会话列表仍能作出反应。
    signal: (previous.pathId === pathId ? previous.signal : 0) + 1,
  };
}

/** 消费一批事件后，下一次持久化读取的起始位置。 */
export function latestRevision(since: number, batch: MasteryEvent[]): number {
  return batch.reduce(
    (highest, event) => Math.max(highest, event.revision),
    since,
  );
}

/**
 * 通过专属 WebSocket 跟踪一个主题。
 *
 * socket 在服务端重放之前注册，从最后提交的修订号恢复，
 * 并以指数退避重连。获得焦点、可见性变化和显式刷新也会通过 REST
 * 与 SQLite 对账，因此无法升级 WebSocket 的代理会降级为"返回时刷新"，
 * 而不是显示过期界面。
 */
export function useMasteryPathActivity(
  pathId: string | null,
): MasteryPathActivity {
  const [feed, setFeed] = useState<ActivityFeed>(EMPTY_FEED);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>({
    pathId: null,
    connection: "offline",
    error: null,
  });
  const cursorRef = useRef<{ pathId: string | null; revision: number }>({
    pathId: null,
    revision: 0,
  });
  const reconcileRef = useRef<() => void>(() => {});

  const refresh = useCallback(() => reconcileRef.current(), []);

  useEffect(() => {
    if (!pathId) return;

    let disposed = false;
    let reconciliation: AbortController | null = null;
    const initialRevision =
      cursorRef.current.pathId === pathId ? cursorRef.current.revision : 0;
    cursorRef.current = { pathId, revision: initialRevision };

    const reconcile = () => {
      if (disposed) return;
      reconciliation?.abort();
      reconciliation = new AbortController();
      const since =
        cursorRef.current.pathId === pathId ? cursorRef.current.revision : 0;
      void fetchProgressEvents(pathId, since, {
        signal: reconciliation.signal,
      })
        .then((batch) => {
          if (disposed) return;
          const revision = latestRevision(since, batch);
          cursorRef.current = { pathId, revision };
          setFeed((previous) =>
            mergeEventBatch(previous, pathId, since, batch, revision),
          );
        })
        .catch((reason: unknown) => {
          if (disposed || reconciliation?.signal.aborted) return;
          setSocketStatus({
            pathId,
            connection: "offline",
            error:
              reason instanceof Error
                ? reason.message
                : "Live update unavailable",
          });
        });
    };
    reconcileRef.current = reconcile;

    const socket = new MasteryTopicSocket(
      pathId,
      {
        onEnvelope: (envelope) => {
          if (disposed) return;
          cursorRef.current = {
            pathId,
            revision: Math.max(cursorRef.current.revision, envelope.revision),
          };
          setFeed((previous) =>
            mergeSocketEnvelope(previous, pathId, envelope),
          );
        },
        onConnecting: () => {
          if (!disposed) {
            setSocketStatus({ pathId, connection: "connecting", error: null });
          }
        },
        onLive: () => {
          if (disposed) return;
          setSocketStatus({ pathId, connection: "live", error: null });
        },
        onDisconnect: () => {
          if (disposed) return;
          setSocketStatus({ pathId, connection: "offline", error: null });
          reconcile();
        },
        onError: (message) => {
          if (disposed) return;
          setSocketStatus({ pathId, connection: "offline", error: message });
        },
      },
      initialRevision,
      {
        shouldReconnect: () =>
          !disposed &&
          (typeof document === "undefined" ||
            document.visibilityState === "visible"),
      },
    );
    socket.start();

    const wake = () => {
      if (document.visibilityState !== "visible") return;
      socket.wake();
      reconcile();
    };
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);

    return () => {
      disposed = true;
      reconciliation?.abort();
      socket.stop();
      reconcileRef.current = () => {};
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [pathId]);

  const current = feed.pathId === pathId ? feed : EMPTY_FEED;
  const status =
    socketStatus.pathId === pathId
      ? socketStatus
      : {
          pathId,
          connection: pathId ? ("connecting" as const) : ("offline" as const),
          error: null,
        };
  return {
    events: current.events,
    revision: current.revision,
    signal: current.signal,
    connection: status.connection,
    error: status.error,
    refresh,
  };
}
