import { resourceUsage } from "@/utils/workspaces-api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type McpSurface,
  deleteMcpSurfaceServer,
  loadMcpSurface,
  writeMcpSurface,
} from "@/widgets/mcp/surface";
import {
  authorizeSpaceMcpServer,
  type McpServerConfig,
  type McpStatusRow,
  type McpStoreState,
  type McpUserView,
} from "@/utils/mcp-api";
import { describeMcpError } from "@/utils/mcp-store";

/**
 * MCP 服务器管理界面背后的状态与处理函数。
 *
 * 变更操作（切换、删除、保存）被表达为界面最终想要的注册表状态；
 * surface 的辅助函数将其转换为 API 所需的写入，并以最新的连接状态回应，
 * 因此一次往返即可让各行及其徽标保持同步。
 */
export function useMcpServers(surface: McpSurface) {
  const { t } = useTranslation();

  const [servers, setServers] = useState<Record<
    string,
    McpServerConfig
  > | null>(null);
  const [statusRows, setStatusRows] = useState<McpStatusRow[]>([]);
  /** 每用户的附加信息（密钥标记、拒绝项、部署视图、上限）。 */
  const [userView, setUserView] = useState<McpUserView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [authorizingName, setAuthorizingName] = useState<string | null>(null);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // 编辑键：编辑时为服务器名，"添加新项"表单为 ""，没有编辑器打开时为 null。
  const [editingKey, setEditingKey] = useState<string | null>(null);

  /**
   * 采纳完整的状态快照——一次加载、一次写入的响应，或在本 hook 之外
   * 完成的写入（目录安装）。这些接口都以相同的结构回应，
   * 因此它们都不需要后续读取。
   */
  const applyState = useCallback((state: McpStoreState) => {
    setServers(state.servers);
    setStatusRows(state.status);
    setUserView(state.user);
  }, []);

  const load = useCallback(async () => {
    try {
      const state = await loadMcpSurface(surface);
      applyState(state);
      setLoadError(null);
      return state;
    } catch (err) {
      setLoadError(describeMcpError(err, t));
    }
  }, [surface, t, applyState]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  useEffect(() => {
    if (!authorizingName) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 10 * 60_000;
    const refresh = async () => {
      const state = await load();
      if (cancelled) return;
      const status = state?.status.find((row) => row.name === authorizingName);
      const authorized = state?.user?.oauth[authorizingName]?.authorized;
      if (
        Date.now() >= deadline ||
        (state && !state.servers[authorizingName]?.enabled) ||
        (authorized &&
          status?.status !== "needs_auth" &&
          status?.status !== "connecting")
      ) {
        setAuthorizingName(null);
        return;
      }
      timer = setTimeout(() => void refresh(), 1500);
    };
    timer = setTimeout(() => void refresh(), 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authorizingName, load]);

  const statusByName = useMemo(() => {
    const map = new Map<string, McpStatusRow>();
    for (const row of statusRows) map.set(row.name, row);
    return map;
  }, [statusRows]);

  const persist = useCallback(
    async (next: Record<string, McpServerConfig>) => {
      setSaving(true);
      setSaveError(null);
      try {
        // 采纳后端报告的状态而非 `next`：在 per-user surface 上文件是权威，
        // 部分应用的写入不能让各行显示一个从未落地的意图。
        applyState(await writeMcpSurface(surface, servers ?? {}, next));
        return true;
      } catch (err) {
        setSaveError(describeMcpError(err, t));
        // 被拒绝的写入可能已应用了 diff 的前几步。
        await load();
        return false;
      } finally {
        setSaving(false);
      }
    },
    [surface, servers, t, load, applyState],
  );

  const toggleExpanded = useCallback((name: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const toggleEnabled = useCallback(
    async (name: string) => {
      if (!servers || saving) return;
      const current = servers[name];
      if (!current) return;
      const next = {
        ...servers,
        [name]: { ...current, enabled: !current.enabled },
      };
      await persist(next);
    },
    [servers, saving, persist],
  );

  const remove = useCallback(
    async (name: string) => {
      if (!servers || saving) return;
      try {
        const origin = surface.writes === "per-server" ? "account" : "deployment";
        const workspaces = await resourceUsage("mcp", `${origin}:${name}`);
        const impact = workspaces.length ? "\n\n" + t("Used by workspaces: {{names}}", { names: workspaces.join(", ") }) : "";
        if (typeof window !== "undefined" && !window.confirm(t('Delete MCP server "{{name}}"?', { name }) + impact)) return;
      } catch (err) {
        setSaveError(describeMcpError(err, t));
        return;
      }
      const next = { ...servers };
      delete next[name];
      if (editingKey === name) setEditingKey(null);
      await persist(next);
    },
    [servers, saving, t, editingKey, persist, surface],
  );

  /**
   * 删除存储拒绝连接的条目（手工编辑的 stdio 服务器）。
   *
   * 它不在 `servers` 中，因此 `remove()` 执行的 diff 根本不会发出任何请求——
   * 用户将面对一行无法清除的条目。仅在 per-server surface 上有意义；
   * registry surface 没有这种条目，因为它本来就接受 stdio。
   */
  const removeRejected = useCallback(
    async (name: string) => {
      if (saving || surface.writes !== "per-server") return;
      if (
        typeof window !== "undefined" &&
        !window.confirm(t('Delete MCP server "{{name}}"?', { name }))
      ) {
        return;
      }
      setSaving(true);
      setSaveError(null);
      try {
        applyState(await deleteMcpSurfaceServer(surface, name));
      } catch (err) {
        setSaveError(describeMcpError(err, t));
      } finally {
        setSaving(false);
      }
    },
    [surface, saving, t, applyState],
  );

  /**
   * 为基于 OAuth 的服务器完成授权。
   *
   * 同意页面属于供应商，因此在新标签页中打开；重定向回来后，
   * 应用的回调路由在服务端完成交换。在等待同意期间轮询，
   * 用户返回时在获得焦点时刷新。
   */
  const authorize = useCallback(
    async (name: string) => {
      if (saving) return;
      setSaving(true);
      setSaveError(null);
      try {
        const url = await authorizeSpaceMcpServer(surface.basePath, name);
        if (!url) throw new Error("no authorization URL");
        setAuthorizingName(name);
        if (typeof window !== "undefined")
          window.open(url, "_blank", "noopener");
      } catch (err) {
        setSaveError(describeMcpError(err, t));
      } finally {
        setSaving(false);
      }
    },
    [surface.basePath, saving, t],
  );

  const save = useCallback(
    async (originalName: string | "", name: string, cfg: McpServerConfig) => {
      if (!servers) return false;
      const next = { ...servers };
      // 重命名：以新名称编辑时删除旧键。
      if (originalName && originalName !== name) delete next[originalName];
      next[name] = cfg;
      const ok = await persist(next);
      if (ok) setEditingKey(null);
      return ok;
    },
    [servers, persist],
  );

  const startAdding = useCallback(() => setEditingKey(""), []);
  const cancelEditing = useCallback(() => setEditingKey(null), []);
  const toggleEditing = useCallback((name: string) => {
    setEditingKey((prev) => (prev === name ? null : name));
  }, []);

  const serverNames = useMemo(
    () => (servers ? Object.keys(servers).sort() : []),
    [servers],
  );

  return {
    servers,
    serverNames,
    statusByName,
    userView,
    loadError,
    saveError,
    saving,
    expanded,
    editingKey,
    reload: load,
    applyState,
    toggleExpanded,
    toggleEnabled,
    toggleEditing,
    startAdding,
    cancelEditing,
    remove,
    removeRejected,
    save,
    authorize,
  };
}
