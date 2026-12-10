import { knowledgeBaseRef } from "@/utils/knowledge-helpers";
import { moveKnowledgeBase, resourceUsage } from "@/utils/workspaces-api";
import { apiFetch, apiUrl } from "@/utils/api";
import type { EmbeddingModelSelection } from "@/modules/knowledge/model/types";

import lazyComponent from "@/router/lazy-component";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "@/router/navigation";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useKnowledgeBases } from "@/hooks/useKnowledgeBases";
import { updateRagProviderMode } from "@/modules/knowledge/api/engines";
import KnowledgeHome, { type KnowledgeHomeSection } from "./KnowledgeHome";
import {
  decodeResourceSegment,
  knowledgeBaseRoute,
} from "@/utils/resource-routes";
import type {
  IndexingLLMSelection,
  LinkedFolderInfo,
  SyncFolderResponse,
} from "@/modules/knowledge/model/types";

const panelLoading = () => (
  <div
    className="flex min-h-0 flex-1 items-center justify-center"
    aria-busy="true"
  >
    <Loader2 className="h-5 w-5 animate-spin text-[var(--muted-foreground)]" />
  </div>
);

// 这些面板不属于知识总览的首次交互。把其庞大的表单和引擎控件排除在
// 总览 bundle 之外，同时仍为直达详情链接对相关面板进行服务端渲染。
const KnowledgeBaseDetail = lazyComponent(() => import("./KnowledgeBaseDetail"), {
  loading: panelLoading,
});
const EngineDetail = lazyComponent(
  () => import("@/modules/knowledge/components/engines/EngineDetail"),
  {
    loading: panelLoading,
  },
);
const CreateKbModal = lazyComponent(() => import("./CreateKbModal"));
const ConnectKiwixModal = lazyComponent(() => import("./ConnectKiwixModal"));

export default function KnowledgePage() {
  const { t } = useTranslation();
  const router = useRouter();
  const routeParams = useParams<{ kbName?: string }>();
  const searchParams = useSearchParams();
  const initialKb = decodeResourceSegment(routeParams.kbName);
  const initialEngine = searchParams.get("engine");
  const initialHomeSection: KnowledgeHomeSection =
    initialEngine || searchParams.get("section") === "engines"
      ? "knowledge-engines"
      : "knowledge-bases";

  const {
    kbs: allKbs,
    providers,
    uploadPolicy,
    loading,
    error,
    setError,
    tasksByKb,
    historyByKb,
    clearHistory,
    refresh,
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
  } = useKnowledgeBases();

  // 已连接的子智能体以 ``type: subagent`` 知识库的形式存储，以便聊天
  // 输入框能选择它们，但它们是智能体而非知识库 —— 应完全排除在知识
  // 中心之外。
  const kbs = useMemo(
    () => allKbs.filter((kb) => kb.metadata?.type !== "subagent"),
    [allKbs],
  );

  const [explicitSelection, setExplicitSelection] = useState<string | null>(
    initialKb,
  );
  const [selectedEngineId, setSelectedEngineId] = useState<string | null>(
    initialEngine,
  );
  const [homeSection, setHomeSection] =
    useState<KnowledgeHomeSection>(initialHomeSection);
  const [createOpen, setCreateOpen] = useState(false);
  const [kiwixOpen, setKiwixOpen] = useState(false);
  const [createPreset, setCreatePreset] = useState<{
    mode: "new" | "link";
    source?: string;
  } | null>(null);

  const openCreate = useCallback(() => {
    setCreatePreset(null);
    setCreateOpen(true);
  }, []);
  const openSource = useCallback((source: "obsidian" | "marginnote4" | "kiwix") => {
    if (source === "kiwix") {
      setKiwixOpen(true);
      return;
    }
    setCreatePreset({ mode: "link", source });
    setCreateOpen(true);
  }, []);
  // 除非通过深层链接进入某个知识库或引擎，否则落在总览控制台。
  const [view, setView] = useState<"home" | "kb" | "engine">(
    initialEngine ? "engine" : initialKb ? "kb" : "home",
  );

  // 动态路由段变化不一定会重新挂载这个客户端页面。浏览器历史导航时
  // 跟随路由更新，而不是用过期的内存选择覆盖路由。
  useEffect(() => {
    if (initialKb) {
      setExplicitSelection(initialKb);
      setView("kb");
    } else if (view === "kb") {
      setExplicitSelection(null);
      setView("home");
    }
    // 只有路由切换才应驱动这次同步。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKb]);

  const openKb = useCallback((name: string) => {
    setHomeSection("knowledge-bases");
    setExplicitSelection(name);
    setView("kb");
  }, []);

  const openEngine = useCallback((id: string) => {
    setHomeSection("knowledge-engines");
    setSelectedEngineId(id);
    setView("engine");
  }, []);

  // 推导出有效选择：若用户的选择仍存在则尊重它，否则回退到默认知识库
  // （或第一个）。不使用 useEffect 链 —— 让状态远离副作用。
  const selectedKbName = useMemo<string | null>(() => {
    // 当目录请求仍在进行中时，不要抹掉对 `/knowledge-bases/<name>` 的
    // 直接访问。加载完成后，下方的常规存在性检查可能会把确实过期的名称
    // 修正为默认知识库。
    if (loading && explicitSelection) return explicitSelection;
    const exact = kbs.find((kb) => knowledgeBaseRef(kb) === explicitSelection);
    if (exact) return knowledgeBaseRef(exact);
    const legacy = kbs.filter((kb) => kb.name === explicitSelection);
    if (legacy.length === 1) return knowledgeBaseRef(legacy[0]);
    if (explicitSelection) return explicitSelection;
    if (!kbs.length) return null;
    return knowledgeBaseRef(kbs.find((kb) => kb.is_default) ?? kbs[0]);
  }, [explicitSelection, kbs, loading]);

  const selectedKb = useMemo(
    () => kbs.find((kb) => knowledgeBaseRef(kb) === selectedKbName) ?? null,
    [kbs, selectedKbName],
  );

  // 保存的链接在移动后可能仍包含原始的完整 ID。
  // 详情端点会通过服务器的移动别名解析该 ID。
  useEffect(() => {
    if (
      loading ||
      !explicitSelection ||
      kbs.some((kb) => knowledgeBaseRef(kb) === explicitSelection || kb.name === explicitSelection)
    ) return;
    let cancelled = false;
    void apiFetch(
      apiUrl(`/api/knowledge-bases/${encodeURIComponent(explicitSelection)}?resource_library=true`),
    )
      .then((response) => response.ok ? response.json() : null)
      .then((detail: { id?: string } | null) => {
        if (!cancelled && detail?.id && kbs.some((kb) => knowledgeBaseRef(kb) === detail.id)) {
          setExplicitSelection(detail.id);
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [explicitSelection, kbs, loading]);

  // 有效的引擎选择：若所选引擎仍存在则尊重该选择。
  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === selectedEngineId) ?? null,
    [providers, selectedEngineId],
  );

  // 把知识库身份保留在路径中。引擎选择与总览分区保持为查询状态，
  // 因为它们是视图/过滤器，而非知识库资源。
  const urlKb = view === "kb" ? (selectedKbName ?? null) : null;
  const urlEngine = view === "engine" ? (selectedProvider?.id ?? null) : null;
  const urlSection =
    view === "home" && homeSection === "knowledge-engines" ? "engines" : null;
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      initialKb === urlKb &&
      searchParams.get("engine") === urlEngine &&
      searchParams.get("section") === urlSection
    ) {
      return;
    }
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    params.delete("kb");
    if (urlEngine) params.set("engine", urlEngine);
    else params.delete("engine");
    if (urlSection) params.set("section", urlSection);
    else params.delete("section");
    const search = params.toString();
    const pathname = knowledgeBaseRoute(urlKb);
    router.replace(search ? `${pathname}?${search}` : pathname, {
      scroll: false,
    });
  }, [initialKb, router, searchParams, urlKb, urlEngine, urlSection]);

  const handleCreate = useCallback(
    async (params: {
      name: string;
      provider: string;
      files: File[];
      storageWorkspaceId?: string;
      pageindexMode?: "flash" | "standard";
      searchMode?: string;
    }) => {
      try {
        const result = await createKb(params);
        openKb(result.id || `account:kb:${params.name}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [createKb, openKb, setError],
  );

  const handleMove = useCallback(
    async (sourceId: string, targetWorkspaceId: string) => {
      try {
        const result = await moveKnowledgeBase(sourceId, targetWorkspaceId);
        await refresh({ force: true });
        openKb(result.target_id);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [openKb, refresh, setError],
  );

  const handleSetDefault = useCallback(
    async (name: string) => {
      try {
        await setDefault(name);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [setDefault, setError],
  );

  const handleDelete = useCallback(
    async (name: string) => {
      try {
        const workspaces = await resourceUsage("knowledge_bases", name);
        const impact = workspaces.length
          ? "\n\n" +
            t("Used by workspaces: {{names}}", { names: workspaces.join(", ") })
          : "";
        if (
          !window.confirm(
            t('Delete knowledge base "{{name}}"?', { name }) + impact,
          )
        )
          return;
        await deleteKb(name);
        if (explicitSelection === name) {
          setExplicitSelection(null);
          setView("home");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [deleteKb, explicitSelection, setError, t],
  );

  const handleUpload = useCallback(
    async (kbName: string, files: File[], destSubdir?: string) => {
      try {
        await uploadFiles(kbName, files, undefined, destSubdir);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [setError, uploadFiles],
  );

  const handleLinkFolder = useCallback(
    async (kbName: string, folderPath: string): Promise<LinkedFolderInfo> => {
      try {
        return await linkFolder(kbName, folderPath);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [linkFolder, setError],
  );

  const handleUnlinkFolder = useCallback(
    async (kbName: string, folderId: string): Promise<void> => {
      try {
        await unlinkFolder(kbName, folderId);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [setError, unlinkFolder],
  );

  const handleSyncFolder = useCallback(
    async (kbName: string, folderId: string): Promise<SyncFolderResponse> => {
      try {
        return await syncLinkedFolder(kbName, folderId);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [setError, syncLinkedFolder],
  );

  const handleReindex = useCallback(
    async (
      kbName: string,
      configFingerprint?: string,
      embeddingModel?: EmbeddingModelSelection,
    ) => {
      try {
        await reindex(kbName, configFingerprint, embeddingModel);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [reindex, setError],
  );

  const handleRetry = useCallback(
    async (kbName: string) => {
      try {
        await retry(kbName);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [retry, setError],
  );

  const handleSelectMode = useCallback(
    async (id: string, mode: string) => {
      try {
        await updateRagProviderMode(id, mode);
        await refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [refresh, setError],
  );

  return (
    <div className="flex h-full flex-col bg-[var(--background)]">
      {error && (
        <div className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-[12.5px] text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <span className="truncate">{error}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh({ force: true })}
              className="rounded-md border border-red-300 px-2 py-0.5 text-[11.5px] font-medium hover:bg-red-100 dark:border-red-900 dark:hover:bg-red-950/50"
            >
              {t("Retry")}
            </button>
            <button
              type="button"
              onClick={() => setError(null)}
              className="rounded-md px-2 py-0.5 text-[11.5px] font-medium hover:bg-red-100 dark:hover:bg-red-950/50"
            >
              {t("Dismiss")}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--muted-foreground)]" />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {view === "home" ? (
            <KnowledgeHome
              kbs={kbs}
              providers={providers}
              onOpenKb={openKb}
              onOpenEngine={openEngine}
              onOpenSource={openSource}
              onCreate={openCreate}
              activeSection={homeSection}
              onSectionChange={setHomeSection}
            />
          ) : view === "engine" && selectedProvider ? (
            <EngineDetail
              provider={selectedProvider}
              kbs={kbs}
              onBack={() => {
                setHomeSection("knowledge-engines");
                setView("home");
              }}
              onOpenKb={openKb}
              onSelectMode={handleSelectMode}
              onChanged={() => void refresh({ force: true })}
              onError={(message) => setError(message)}
            />
          ) : view === "engine" ? (
            // 所选引擎已消失（例如供应商列表变化）；返回首页。
            <KnowledgeHome
              kbs={kbs}
              providers={providers}
              onOpenKb={openKb}
              onOpenEngine={openEngine}
              onOpenSource={openSource}
              onCreate={openCreate}
              activeSection={homeSection}
              onSectionChange={setHomeSection}
            />
          ) : (
            <KnowledgeBaseDetail
              kb={selectedKb}
              uploadPolicy={uploadPolicy}
              task={
                selectedKb ? tasksByKb[knowledgeBaseRef(selectedKb)] : undefined
              }
              history={
                selectedKb
                  ? (historyByKb[knowledgeBaseRef(selectedKb)] ?? [])
                  : []
              }
              onCreate={openCreate}
              onUpload={handleUpload}
              onLinkFolder={handleLinkFolder}
              onUnlinkFolder={handleUnlinkFolder}
              onSyncFolder={handleSyncFolder}
              onReindex={handleReindex}
              onRetry={handleRetry}
              onSetDefault={handleSetDefault}
              onDelete={handleDelete}
              onMove={handleMove}
              onClearHistory={clearHistory}
              onBack={() => {
                setHomeSection("knowledge-bases");
                setView("home");
              }}
            />
          )}
        </div>
      )}

      {createOpen ? (
        <CreateKbModal
          isOpen
          onClose={() => setCreateOpen(false)}
          providers={providers}
          uploadPolicy={uploadPolicy}
          onCreate={handleCreate}
          onConnectLinkedFolder={connectLinkedFolder}
          onConnectObsidian={connectObsidian}
          onConnectLightRagServer={connectLightRagServer}
          onConnectWeKnora={connectWeKnora}
          onConnectMarginNote4={connectMarginNote4}
          onConnectIma={connectIma}
          initialMode={createPreset?.mode}
          initialSource={createPreset?.source}
          onConfigureProvider={(providerId) => {
            setCreateOpen(false);
            openEngine(providerId);
          }}
        />
      ) : null}
      {kiwixOpen ? (
        <ConnectKiwixModal
          onClose={() => setKiwixOpen(false)}
          onConnect={async (params) => {
            await connectKiwix(params);
            openKb(`account:kb:${params.name}`);
          }}
        />
      ) : null}
    </div>
  );
}
