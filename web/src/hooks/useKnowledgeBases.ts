import { knowledgeBaseRef } from "@/utils/knowledge-helpers";
import type { EmbeddingModelSelection } from "@/modules/knowledge/model/types";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  connectImaKnowledgeBase as connectImaApi,
  connectKiwix as connectKiwixApi,
  connectWeKnora as connectWeKnoraApi,
  connectLinkedFolder as connectLinkedFolderApi,
  connectMarginNote4Library as connectMarginNote4Api,
  connectObsidianVault as connectObsidianApi,
  createKnowledgeBase as createKbApi,
  deleteKnowledgeBase as deleteKbApi,
  getKnowledgeUploadPolicy,
  invalidateKnowledgeCaches,
  listKnowledgeBases,
  listRagProviders,
  reindexKnowledgeBase as reindexKbApi,
  retryKnowledgeBase as retryKbApi,
  setDefaultKnowledgeBase as setDefaultKbApi,
  type KnowledgeTaskResponse,
  type KnowledgeUploadPolicy,
  type RagProviderSummary,
} from "@/modules/knowledge/api/catalog";
import { connectLightRagServer as connectLightRagServerApi } from "@/modules/knowledge/api/engines";
import { uploadKnowledgeBaseFiles as uploadKbApi } from "@/modules/knowledge/api/files";
import {
  linkFolder as linkFolderApi,
  syncLinkedFolder as syncLinkedFolderApi,
  unlinkFolder as unlinkFolderApi,
} from "@/modules/knowledge/api/folders";
import type {
  LinkedFolderInfo,
  SyncFolderResponse,
} from "@/modules/knowledge/model/types";
import {
  DEFAULT_UPLOAD_POLICY,
  type KnowledgeBase,
  type ProgressInfo,
  kbHasLiveProgress,
} from "@/utils/knowledge-helpers";
import { useKnowledgeProgress } from "@/hooks/useKnowledgeProgress";
import { useKnowledgeHistory } from "@/hooks/useKnowledgeHistory";

const DEFAULT_PROVIDER_FALLBACK: RagProviderSummary[] = [
  {
    id: "llamaindex",
    name: "LlamaIndex",
    description: "Pure vector retrieval, fastest processing speed.",
  },
];

interface LoadOptions {
  force?: boolean;
  showSpinner?: boolean;
}

export function useKnowledgeBases() {
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [providers, setProviders] = useState<RagProviderSummary[]>([]);
  const [uploadPolicy, setUploadPolicy] = useState<KnowledgeUploadPolicy>(
    DEFAULT_UPLOAD_POLICY,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshRef = useRef<(opts?: LoadOptions) => Promise<void>>(
    async () => {},
  );
  const history = useKnowledgeHistory();

  const progress = useKnowledgeProgress({
    onComplete: (kbName) => {
      void refreshRef.current({ force: true, showSpinner: false });
      // 收到完成事件后自动刷新一次。完成事件可能在服务端该知识库仍有
      // 进行中的进度时触发，因此强制刷新以同步实际状态。
      void kbName;
    },
    onTaskSettled: (kbName, final) => {
      history.append(kbName, {
        taskId: final.taskId,
        kind: final.kind,
        label: final.label,
        status: final.error ? "error" : "completed",
        startedAt: final.startedAt,
        completedAt: final.completedAt,
        error: final.error,
        logTail: final.logs,
      });
    },
  });

  const load = useCallback(
    async (opts?: LoadOptions) => {
      const showSpinner = opts?.showSpinner ?? true;
      if (showSpinner) setLoading(true);
      setError(null);
      try {
        const [kbList, providerList, policy] = await Promise.all([
          listKnowledgeBases({ force: opts?.force }),
          listRagProviders({ force: opts?.force }),
          getKnowledgeUploadPolicy({ force: opts?.force }).catch(
            () => DEFAULT_UPLOAD_POLICY,
          ),
        ]);
        const typedKbs = kbList as KnowledgeBase[];
        setKbs(typedKbs);
        setUploadPolicy(policy);
        // 在 4 秒索引轮询期间，若内容未变则保持数组引用稳定，
        // 避免以 `providers` 为依赖的使用方重复触发。
        setProviders((prev) => {
          const next = providerList.length
            ? providerList
            : DEFAULT_PROVIDER_FALLBACK;
          return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
        });

        // 对仍在进行中的知识库自动重新订阅进度
        // （例如用户在索引过程中离开又返回）。
        for (const kb of typedKbs) {
          const status = kb.status ?? kb.statistics?.status;
          const kbProgress = kb.progress ?? kb.statistics?.progress;
          if (status === "error" && kbProgress) {
            progress.setProgress(
              knowledgeBaseRef(kb),
              kbProgress as ProgressInfo,
            );
            continue;
          }
          if (
            kbHasLiveProgress({ ...kb, progress: kbProgress as ProgressInfo })
          ) {
            progress.resumeTask(
              knowledgeBaseRef(kb),
              (kbProgress as ProgressInfo) ?? {},
              kb.name,
            );
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [progress],
  );

  useEffect(() => {
    refreshRef.current = load;
  }, [load]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 组合视图：把实时进度合并进每个知识库，让使用方看到单一事实来源
  // （状态 + 进度）。
  const combinedKbs = useMemo<KnowledgeBase[]>(
    () =>
      kbs.map((kb) => ({
        ...kb,
        status: kb.status ?? kb.statistics?.status,
        progress:
          progress.progressByKb[knowledgeBaseRef(kb)] ||
          kb.progress ||
          kb.statistics?.progress,
      })),
    [kbs, progress.progressByKb],
  );

  const hasActiveWork = useMemo(
    () =>
      combinedKbs.some((kb) => kbHasLiveProgress(kb)) ||
      Object.values(progress.tasksByKb).some((task) => task.executing),
    [combinedKbs, progress.tasksByKb],
  );

  // 有任务进行时，每 4 秒轮询一次列表，以获取 WS / SSE 通道可能未呈现的
  // 服务端状态（例如 rag_initialized 翻转）。
  useEffect(() => {
    if (!hasActiveWork) return;
    const interval = window.setInterval(() => {
      void load({ force: true, showSpinner: false });
    }, 4000);
    return () => window.clearInterval(interval);
  }, [hasActiveWork, load]);

  // ── 变更操作 ──
  const createKb = useCallback(
    async (params: {
      name: string;
      provider: string;
      files: File[];
      storageWorkspaceId?: string;
      pageindexMode?: "flash" | "standard";
      searchMode?: string;
      embeddingModel?: EmbeddingModelSelection;
    }): Promise<KnowledgeTaskResponse> => {
      const result = await createKbApi(params);
      invalidateKnowledgeCaches();
      const fileCount = params.files.length;
      if (result.task_id) {
        progress.startTask({
          kbName: result.id || params.name,
          taskId: result.task_id,
          kind: "create",
          label: `Create ${params.name}`,
          initialLogs: [
            `Queued create task for ${params.name}.`,
            "Waiting for backend indexing logs...",
          ],
          seed: {
            stage: "initializing",
            message: "Initializing knowledge base...",
            current: 0,
            total: fileCount,
            progress_percent: 0,
          },
        });
      }
      await load({ force: true, showSpinner: false });
      return result;
    },
    [load, progress],
  );

  const uploadFiles = useCallback(
    async (
      kbName: string,
      files: File[],
      provider?: string,
      destSubdir?: string,
    ): Promise<KnowledgeTaskResponse> => {
      const result = await uploadKbApi(kbName, files, { provider, destSubdir });
      invalidateKnowledgeCaches();
      const fileCount = files.length;
      if (result.task_id) {
        progress.startTask({
          kbName,
          taskId: result.task_id,
          kind: "upload",
          label: `Upload to ${kbName}`,
          initialLogs: [
            `Queued upload task for ${kbName}.`,
            "Waiting for backend indexing logs...",
          ],
          seed: {
            stage: "processing_documents",
            message: `Processing ${fileCount} files...`,
            current: 0,
            total: fileCount,
            progress_percent: 0,
          },
        });
      } else {
        progress.subscribeWs(kbName);
      }
      await load({ force: true, showSpinner: false });
      return result;
    },
    [load, progress],
  );

  const setDefault = useCallback(
    async (kbName: string) => {
      await setDefaultKbApi(kbName);
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const reindex = useCallback(
    async (
      kbName: string,
      configFingerprint?: string,
      embeddingModel?: EmbeddingModelSelection,
    ): Promise<KnowledgeTaskResponse> => {
      const result = await reindexKbApi(
        kbName,
        configFingerprint,
        embeddingModel,
      );
      if (result.noop) {
        await load({ force: true, showSpinner: false });
        return result;
      }
      if (result.task_id) {
        progress.startTask({
          kbName,
          taskId: result.task_id,
          kind: "reindex",
          label: `Re-index ${kbName}`,
          initialLogs: [
            `Queued re-index task for ${kbName}.`,
            "Waiting for backend indexing logs...",
          ],
        });
      }
      await load({ force: true, showSpinner: false });
      return result;
    },
    [load, progress],
  );

  const retry = useCallback(
    async (kbName: string): Promise<KnowledgeTaskResponse> => {
      const result = await retryKbApi(kbName);
      if (result.task_id) {
        progress.startTask({
          kbName,
          taskId: result.task_id,
          kind: "retry",
          label: `Retry ${kbName}`,
          initialLogs: [
            `Queued retry task for ${kbName}.`,
            "Waiting for backend indexing logs...",
          ],
        });
      } else {
        progress.subscribeWs(kbName);
      }
      await load({ force: true, showSpinner: false });
      return result;
    },
    [load, progress],
  );

  const deleteKb = useCallback(
    async (kbName: string) => {
      await deleteKbApi(kbName);
      progress.cleanupKb(kbName);
      history.removeKb(kbName);
      await load({ force: true, showSpinner: false });
    },
    [history, load, progress],
  );

  const connectObsidian = useCallback(
    async (params: { name: string; vaultPath: string }) => {
      await connectObsidianApi(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const connectLinkedFolder = useCallback(
    async (params: { name: string; folderPath: string; provider: string }) => {
      await connectLinkedFolderApi(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const linkFolder = useCallback(
    async (kbName: string, folderPath: string): Promise<LinkedFolderInfo> => {
      const result = await linkFolderApi(kbName, folderPath);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
      return result;
    },
    [load],
  );

  const unlinkFolder = useCallback(
    async (kbName: string, folderId: string): Promise<void> => {
      await unlinkFolderApi(kbName, folderId);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const syncLinkedFolder = useCallback(
    async (kbName: string, folderId: string): Promise<SyncFolderResponse> => {
      const result = await syncLinkedFolderApi(kbName, folderId);
      if (result.task_id) {
        progress.startTask({
          kbName,
          taskId: result.task_id,
          kind: "sync",
          label: "Sync linked folder",
          initialLogs: [
            "Queued linked-folder sync.",
            "Waiting for backend indexing logs...",
          ],
          seed: {
            stage: "starting",
            message: result.message,
            current: 0,
            total: result.file_count,
            progress_percent: 0,
          },
        });
      }
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
      return result;
    },
    [load, progress],
  );

  const connectLightRagServer = useCallback(
    async (params: {
      name: string;
      serverUrl: string;
      apiKey?: string;
      mode?: string;
    }) => {
      await connectLightRagServerApi(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const connectMarginNote4 = useCallback(
    async (params: { name: string }) => {
      await connectMarginNote4Api(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const connectWeKnora = useCallback(
    async (params: {
      name: string;
      serverUrl: string;
      apiKey: string;
      knowledgeBaseId: string;
    }) => {
      await connectWeKnoraApi(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const connectIma = useCallback(
    async (params: {
      name: string;
      clientId: string;
      apiKey: string;
      knowledgeBaseId: string;
    }) => {
      await connectImaApi(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  const connectKiwix = useCallback(
    async (params: { name: string; serverUrl: string; zimName: string }) => {
      await connectKiwixApi(params);
      invalidateKnowledgeCaches();
      await load({ force: true, showSpinner: false });
    },
    [load],
  );

  return {
    kbs: combinedKbs,
    rawKbs: kbs,
    providers,
    uploadPolicy,
    loading,
    error,
    setError,
    progressByKb: progress.progressByKb,
    tasksByKb: progress.tasksByKb,
    dismissTask: progress.dismissTask,
    historyByKb: history.historyByKb,
    clearHistory: history.clearKb,
    refresh: load,
    createKb,
    uploadFiles,
    setDefault,
    reindex,
    retry,
    deleteKb,
    connectObsidian,
    connectLinkedFolder,
    linkFolder,
    unlinkFolder,
    syncLinkedFolder,
    connectLightRagServer,
    connectWeKnora,
    connectMarginNote4,
    connectIma,
    connectKiwix,
  };
}

export type UseKnowledgeBasesReturn = ReturnType<typeof useKnowledgeBases>;
