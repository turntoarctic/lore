import { browserStorage } from "@/core/storage";

import { useCallback, useEffect, useState } from "react";
import type { TaskKind } from "@/hooks/useKnowledgeProgress";

export interface HistoryEntry {
  id: string;
  taskId: string;
  kind: TaskKind;
  label: string;
  status: "completed" | "error";
  startedAt: number;
  completedAt: number;
  fileCount?: number;
  error?: string | null;
  /** 日志行的尾部（有上限），用于事后检查。 */
  logTail: string[];
}

const STORAGE_KEY = "knowledge:history:v1";
const MAX_PER_KB = 20;
const MAX_LOG_LINES = 80;
const MAX_LOG_CHARS = 8 * 1024;

interface HistoryStore {
  byKb: Record<string, HistoryEntry[]>;
}

function readStore(): HistoryStore {
  if (typeof window === "undefined") return { byKb: {} };
  try {
    const raw = browserStorage.readRaw("local", STORAGE_KEY);
    if (!raw) return { byKb: {} };
    const parsed = JSON.parse(raw) as HistoryStore;
    if (parsed && typeof parsed === "object" && parsed.byKb) {
      return { byKb: parsed.byKb };
    }
  } catch {
    // 已损坏或不可用——向下执行
  }
  return { byKb: {} };
}

function writeStore(store: HistoryStore) {
  if (typeof window === "undefined") return;
  try {
    browserStorage.writeRaw("local", STORAGE_KEY, JSON.stringify(store));
  } catch {
    // 超出配额；忽略
  }
}

function trimLogs(logs: string[]): string[] {
  const tail = logs.slice(-MAX_LOG_LINES);
  // 同时限制总大小，以防单行过长。
  let total = 0;
  const out: string[] = [];
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = tail[i];
    total += line.length + 1;
    if (total > MAX_LOG_CHARS) break;
    out.unshift(line);
  }
  return out;
}

export function useKnowledgeHistory() {
  const [store, setStore] = useState<HistoryStore>({ byKb: {} });

  // 挂载时从 localStorage 水合。首次渲染必须为空，使 SSR 与客户端首次渲染
  // 一致——只有水合完成后才能读取浏览器存储。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStore(readStore());
  }, []);

  // 跨标签页同步：当存储在其他位置变化时刷新。
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      setStore(readStore());
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, []);

  const append = useCallback(
    (kbName: string, entry: Omit<HistoryEntry, "id">) => {
      setStore((prev) => {
        const existing = prev.byKb[kbName] ?? [];
        // 按 taskId 去重——最终的进度事件有时会触发两次。
        if (existing.some((e) => e.taskId === entry.taskId)) {
          return prev;
        }
        const next: HistoryEntry = {
          ...entry,
          logTail: trimLogs(entry.logTail || []),
          id: `${entry.taskId}:${entry.completedAt}`,
        };
        const updated = [next, ...existing].slice(0, MAX_PER_KB);
        const newStore = {
          byKb: { ...prev.byKb, [kbName]: updated },
        };
        writeStore(newStore);
        return newStore;
      });
    },
    [],
  );

  const renameKb = useCallback((from: string, to: string) => {
    setStore((prev) => {
      if (!(from in prev.byKb)) return prev;
      const newByKb = { ...prev.byKb };
      newByKb[to] = newByKb[from];
      delete newByKb[from];
      const next = { byKb: newByKb };
      writeStore(next);
      return next;
    });
  }, []);

  const removeKb = useCallback((kbName: string) => {
    setStore((prev) => {
      if (!(kbName in prev.byKb)) return prev;
      const newByKb = { ...prev.byKb };
      delete newByKb[kbName];
      const next = { byKb: newByKb };
      writeStore(next);
      return next;
    });
  }, []);

  const clearKb = useCallback((kbName: string) => removeKb(kbName), [removeKb]);

  return {
    historyByKb: store.byKb,
    append,
    renameKb,
    removeKb,
    clearKb,
  };
}

export type UseKnowledgeHistoryReturn = ReturnType<typeof useKnowledgeHistory>;
