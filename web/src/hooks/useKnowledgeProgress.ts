import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl, wsUrl } from "@/utils/api";
import {
  progressMessage,
  taskFailureMessage,
  type ProgressInfo,
} from "@/utils/knowledge-helpers";
import { useTranslation } from "react-i18next";

export type TaskKind = "create" | "upload" | "sync" | "reindex" | "retry";

export interface TaskState {
  taskId: string;
  kind: TaskKind;
  label: string;
  logs: string[];
  executing: boolean;
  error: string | null;
  errorCode?: string;
  retryable?: boolean;
}

export function appendTaskLog(logs: string[], message?: string): string[] {
  const line = String(message || "").trim();
  if (!line || logs.at(-1) === line) return logs;
  return [...logs, line];
}

export function taskStateAfterProgress(
  current: TaskState,
  expectedTaskId: string | undefined,
  progress: ProgressInfo,
  /** 默认为键本身，即未翻译的英文。 */
 t: TFunction = ((key: string) => key) as unknown as TFunction,
): TaskState {
  const taskId = expectedTaskId || progress.task_id;
  if (taskId && current.taskId !== taskId) return current;
  const logs = appendTaskLog(current.logs, progressMessage(progress, t));
  if (progress.stage === "completed") {
    return { ...current, logs, executing: false, error: null };
  }
  if (progress.stage === "error") {
    return {
      ...current,
      logs,
      executing: false,
      error: progress.error || progressMessage(progress, t) || "Task failed",
      errorCode: progress.error_code,
      retryable: progress.retryable,
    };
  }
  return logs === current.logs ? current : { ...current, logs };
}

interface UseKnowledgeProgressOptions {
  onComplete?: (kbName: string) => void;
  /**
   * 每个任务落定（成功或失败）时调用一次，传入最终的任务状态。
   * 让父组件能够持久化一条历史记录。
   */
  onTaskSettled?: (
    kbName: string,
    final: TaskState & { startedAt: number; completedAt: number },
  ) => void;
}

export function useKnowledgeProgress(options?: UseKnowledgeProgressOptions) {
  // 进度行以英文模板加值的形式到达；本 hook 是第一个知道查看者语言的地方。
  const { t } = useTranslation();
  const onCompleteRef = useRef(options?.onComplete);
  const onTaskSettledRef = useRef(options?.onTaskSettled);
  useEffect(() => {
    onCompleteRef.current = options?.onComplete;
  }, [options?.onComplete]);
  useEffect(() => {
    onTaskSettledRef.current = options?.onTaskSettled;
  }, [options?.onTaskSettled]);

  const startedAtRef = useRef<Record<string, number>>({});

  const [progressByKb, setProgressByKb] = useState<
    Record<string, ProgressInfo>
  >({});
  const [tasksByKb, setTasksByKb] = useState<Record<string, TaskState>>({});

  const socketsRef = useRef<Record<string, WebSocket>>({});
  const sourcesRef = useRef<Record<string, EventSource>>({});
  // 任务落定后也要保留任务标识：过期的列表响应不得在下一个轮询周期
  // 重新打开同一条流或抹掉其日志。
  const trackedTaskIdsRef = useRef<Record<string, string>>({});
  const resumeTaskRef = useRef<
    ((kbName: string, progress: ProgressInfo, label?: string) => void) | null
  >(null);
  const socketTargetsRef = useRef<
    Record<string, { taskId?: string; retry: number }>
  >({});
  const socketRetryTimersRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const subscribeWsRef = useRef<
    ((kbName: string, expectedTaskId?: string) => void) | null
  >(null);

  const closeSocket = useCallback((kbName: string) => {
    delete socketTargetsRef.current[kbName];
    const retryTimer = socketRetryTimersRef.current[kbName];
    if (retryTimer) clearTimeout(retryTimer);
    delete socketRetryTimersRef.current[kbName];
    const socket = socketsRef.current[kbName];
    delete socketsRef.current[kbName];
    socket?.close();
  }, []);

  const closeSource = useCallback((kbName: string) => {
    sourcesRef.current[kbName]?.close();
    delete sourcesRef.current[kbName];
  }, []);

  const closeAll = useCallback(() => {
    Object.values(socketRetryTimersRef.current).forEach((timer) =>
      clearTimeout(timer),
    );
    socketRetryTimersRef.current = {};
    socketTargetsRef.current = {};
    Object.values(socketsRef.current).forEach((s) => s.close());
    socketsRef.current = {};
    Object.values(sourcesRef.current).forEach((s) => s.close());
    sourcesRef.current = {};
    trackedTaskIdsRef.current = {};
  }, []);

  const setProgress = useCallback((kbName: string, info: ProgressInfo) => {
    setProgressByKb((prev) => ({ ...prev, [kbName]: info }));
  }, []);

  const clearProgress = useCallback((kbName: string) => {
    setProgressByKb((prev) => {
      if (!(kbName in prev)) return prev;
      const next = { ...prev };
      delete next[kbName];
      return next;
    });
  }, []);

  const subscribeWs = useCallback(
    (kbName: string, expectedTaskId?: string) => {
      if (
        socketTargetsRef.current[kbName]?.taskId === expectedTaskId &&
        (socketsRef.current[kbName] || socketRetryTimersRef.current[kbName])
      )
        return;
      const previous = socketsRef.current[kbName];
      delete socketsRef.current[kbName];
      previous?.close();
      const retryTimer = socketRetryTimersRef.current[kbName];
      if (retryTimer) clearTimeout(retryTimer);
      delete socketRetryTimersRef.current[kbName];
      const existingTarget = socketTargetsRef.current[kbName];
      socketTargetsRef.current[kbName] = {
        taskId: expectedTaskId,
        retry:
          existingTarget && existingTarget.taskId === expectedTaskId
            ? existingTarget.retry
            : 0,
      };
      const queryParams = new URLSearchParams();
      if (expectedTaskId) queryParams.set("task_id", expectedTaskId);
      if (/^\/knowledge-bases(?:\/|$)/.test(window.location.pathname)) queryParams.set("resource_library", "true");
      const query = queryParams.size ? `?${queryParams}` : "";
      const socket = new WebSocket(
        wsUrl(
          `/ws/knowledge-bases/${encodeURIComponent(kbName)}/progress${query}`,
        ),
      );
      socketsRef.current[kbName] = socket;

      socket.onopen = () => {
        const target = socketTargetsRef.current[kbName];
        if (target && target.taskId === expectedTaskId) target.retry = 0;
      };

      socket.onmessage = (event) => {
        if (socketsRef.current[kbName] !== socket) return;
        try {
          const raw = JSON.parse(event.data) as {
            type?: string;
            data?: ProgressInfo;
          } & ProgressInfo;
          const progress: ProgressInfo =
            raw?.type === "progress" && raw.data ? raw.data : raw;
          if (!progress || typeof progress !== "object") return;
          if (
            expectedTaskId &&
            progress.task_id &&
            progress.task_id !== expectedTaskId
          ) {
            return;
          }
          setProgress(kbName, progress);
          const stage = progress.stage;
          const terminal = stage === "completed" || stage === "error";
          if (!expectedTaskId && progress.task_id && !terminal) {
            resumeTaskRef.current?.(kbName, progress);
          }
          setTasksByKb((prev) => {
            const current = prev[kbName];
            if (!current) return prev;
            const finalState = taskStateAfterProgress(
              current,
              expectedTaskId,
              progress,
              t,
            );
            if (finalState === current) return prev;
            const startedAt =
              startedAtRef.current[`${kbName}:${current.taskId}`] ?? Date.now();
            if (terminal && current.executing) {
              delete startedAtRef.current[`${kbName}:${current.taskId}`];
              onTaskSettledRef.current?.(kbName, {
                ...finalState,
                status: finalState.error ? "error" : "completed",
                startedAt,
                completedAt: Date.now(),
              } as TaskState & {
                startedAt: number;
                completedAt: number;
                status: "error" | "completed";
              });
            }
            return { ...prev, [kbName]: finalState };
          });
          if (stage === "completed" || stage === "error") {
            closeSocket(kbName);
            closeSource(kbName);
            onCompleteRef.current?.(kbName);
          }
        } catch {
          // 忽略格式错误的事件
        }
      };

      socket.onerror = () => socket.close();
      socket.onclose = () => {
        if (socketsRef.current[kbName] !== socket) return;
        delete socketsRef.current[kbName];
        const target = socketTargetsRef.current[kbName];
        if (!target || target.taskId !== expectedTaskId) return;
        const delay = Math.min(500 * 2 ** target.retry, 5000);
        target.retry += 1;
        socketRetryTimersRef.current[kbName] = setTimeout(() => {
          delete socketRetryTimersRef.current[kbName];
          const latest = socketTargetsRef.current[kbName];
          if (!latest || latest.taskId !== expectedTaskId) return;
          subscribeWsRef.current?.(kbName, expectedTaskId);
        }, delay);
      };
    },
    [closeSocket, closeSource, setProgress, t],
  );

  useEffect(() => {
    subscribeWsRef.current = subscribeWs;
    return () => {
      if (subscribeWsRef.current === subscribeWs) {
        subscribeWsRef.current = null;
      }
    };
  }, [subscribeWs]);

  const openTaskStream = useCallback(
    (
      kbName: string,
      taskId: string,
      kind: TaskKind,
      label: string,
      initialLogs: string[] = [],
    ) => {
      closeSource(kbName);
      trackedTaskIdsRef.current[kbName] = taskId;
      startedAtRef.current[`${kbName}:${taskId}`] = Date.now();
      setTasksByKb((prev) => ({
        ...prev,
        [kbName]: {
          taskId,
          kind,
          label,
          logs: initialLogs,
          executing: true,
          error: null,
        },
      }));

      const source = new EventSource(
        apiUrl(
          `/api/knowledge-bases/tasks/${encodeURIComponent(taskId)}/stream`,
        ),
        { withCredentials: true },
      );
      sourcesRef.current[kbName] = source;

      let settled = false;

      source.addEventListener("process_log", (event) => {
        if (sourcesRef.current[kbName] !== source) return;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as {
            message?: string;
          };
          if (!payload.message) return;
          setTasksByKb((prev) => {
            const current = prev[kbName];
            if (!current || current.taskId !== taskId) return prev;
            const logs = appendTaskLog(current.logs, payload.message);
            if (logs === current.logs) return prev;
            return {
              ...prev,
              [kbName]: {
                ...current,
                logs,
              },
            };
          });
        } catch {
          // 忽略格式错误的进程日志
        }
      });

      source.addEventListener("progress", (event) => {
        if (sourcesRef.current[kbName] !== source) return;
        try {
          const payload = JSON.parse(
            (event as MessageEvent).data,
          ) as ProgressInfo;
          setProgress(kbName, payload);
          // 进度条读取 `percent`；日志框读取 `task.logs`。
          // 同时展示消息，让"Describing images: m/n"和"Embedding batches: N/M"
          // 实时流入日志框（而不只在完成时）。与最后一行去重：process_log
          // 可能已经通过 _task_log 发出过同样的消息。
          const line = progressMessage(payload, t);
          if (line) {
            setTasksByKb((prev) => {
              const current = prev[kbName];
              if (!current || current.taskId !== taskId) return prev;
              const logs = appendTaskLog(current.logs, line);
              if (logs === current.logs) return prev;
              return {
                ...prev,
                [kbName]: {
                  ...current,
                  logs,
                },
              };
            });
          }
        } catch {
          // 忽略格式错误的进度
        }
      });

      source.addEventListener("complete", () => {
        if (sourcesRef.current[kbName] !== source) return;
        settled = true;
        setTasksByKb((prev) => {
          const current = prev[kbName];
          if (!current || current.taskId !== taskId) return prev;
          if (!current.executing) return prev;
          const finalState = { ...current, executing: false };
          const startedAt =
            startedAtRef.current[`${kbName}:${taskId}`] ?? Date.now();
          delete startedAtRef.current[`${kbName}:${taskId}`];
          onTaskSettledRef.current?.(kbName, {
            ...finalState,
            status: "completed",
            startedAt,
            completedAt: Date.now(),
          } as TaskState & {
            startedAt: number;
            completedAt: number;
            status: "completed";
          });
          return { ...prev, [kbName]: finalState };
        });
        closeSource(kbName);
        onCompleteRef.current?.(kbName);
      });

      source.addEventListener("failed", (event) => {
        if (sourcesRef.current[kbName] !== source) return;
        settled = true;
        let detail = "Task failed";
        let errorCode: string | undefined;
        let retryable: boolean | undefined;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as {
            detail?: string;
            details?: string;
            error_code?: string;
            retryable?: boolean;
          };
          detail = taskFailureMessage(payload);
          errorCode = payload.error_code;
          retryable = payload.retryable;
        } catch {
          // 忽略格式错误的失败事件
        }
        setTasksByKb((prev) => {
          const current = prev[kbName];
          if (!current || current.taskId !== taskId) return prev;
          if (!current.executing) return prev;
          const finalState = {
            ...current,
            executing: false,
            error: detail,
            errorCode,
            retryable,
          };
          const startedAt =
            startedAtRef.current[`${kbName}:${taskId}`] ?? Date.now();
          delete startedAtRef.current[`${kbName}:${taskId}`];
          onTaskSettledRef.current?.(kbName, {
            ...finalState,
            startedAt,
            completedAt: Date.now(),
          } as TaskState & {
            startedAt: number;
            completedAt: number;
          });
          return { ...prev, [kbName]: finalState };
        });
        closeSource(kbName);
        onCompleteRef.current?.(kbName);
      });

      source.onerror = () => {
        if (settled) return;
        // EventSource 会自动重连。SSE 重连期间，进度 WebSocket 仍是
        // 终态的权威回退来源。
      };
    },
    [closeSource, setProgress, t],
  );

  const startTask = useCallback(
    (params: {
      kbName: string;
      taskId: string;
      kind: TaskKind;
      label: string;
      seed?: ProgressInfo;
      initialLogs?: string[];
    }) => {
      const { kbName, taskId, kind, label, seed, initialLogs } = params;
      if (seed) setProgress(kbName, { ...seed, task_id: taskId });
      openTaskStream(kbName, taskId, kind, label, initialLogs);
      subscribeWs(kbName, taskId);
    },
    [openTaskStream, setProgress, subscribeWs],
  );

  const resumeTask = useCallback(
    (kbName: string, snapshot: ProgressInfo, label = kbName) => {
      setProgress(kbName, snapshot);
      const taskId = snapshot.task_id;
      if (!taskId) {
        subscribeWs(kbName);
        return;
      }
      if (trackedTaskIdsRef.current[kbName] === taskId) return;
      const kind: TaskKind = taskId.startsWith("kb_init_")
        ? "create"
        : taskId.startsWith("kb_reindex_")
          ? "reindex"
          : "upload";
      const message = progressMessage(snapshot, t);
      openTaskStream(kbName, taskId, kind, label, message ? [message] : []);
      subscribeWs(kbName, taskId);
    },
    [openTaskStream, setProgress, subscribeWs, t],
  );

  useEffect(() => {
    resumeTaskRef.current = resumeTask;
    return () => {
      resumeTaskRef.current = null;
    };
  }, [resumeTask]);

  const dismissTask = useCallback(
    (kbName: string) => {
      closeSocket(kbName);
      closeSource(kbName);
      delete trackedTaskIdsRef.current[kbName];
      setTasksByKb((prev) => {
        if (!(kbName in prev)) return prev;
        const next = { ...prev };
        delete next[kbName];
        return next;
      });
    },
    [closeSocket, closeSource],
  );

  const cleanupKb = useCallback(
    (kbName: string) => {
      closeSocket(kbName);
      closeSource(kbName);
      clearProgress(kbName);
      delete trackedTaskIdsRef.current[kbName];
      setTasksByKb((prev) => {
        if (!(kbName in prev)) return prev;
        const next = { ...prev };
        delete next[kbName];
        return next;
      });
    },
    [clearProgress, closeSocket, closeSource],
  );

  useEffect(() => {
    return () => {
      closeAll();
    };
  }, [closeAll]);

  return {
    progressByKb,
    tasksByKb,
    setProgress,
    clearProgress,
    subscribeWs,
    startTask,
    resumeTask,
    dismissTask,
    cleanupKb,
  };
}
