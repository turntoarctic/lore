import { useEffect, useState } from "react";

import {
  getWorkspaceResources,
  type ChatWorkspaceRegistration,
  type WorkspaceResourceOption,
} from "@/utils/workspaces-api";
import { CREATIONS_SAVED_EVENT } from "@/utils/creations";

export interface ComposerResourceCatalog {
  skills: WorkspaceResourceOption[];
  mcp: WorkspaceResourceOption[];
}

const EMPTY: ComposerResourceCatalog = { skills: [], mcp: [] };

/**
 * 本会话可将其范围收窄到的技能与 MCP 服务器。
 *
 * 目录接口回答的是"该账号能看到什么"，对技能已按工作区过滤，但对 MCP 没有，
 * 因此这里还要再应用工作区自身的允许列表。这不只是为了整洁：后端会把某个
 * 轮次的选择与同一允许列表求交集，所以这里提供但被工作区排除的任何选项，
 * 都会变成用户勾选后毫无效果的选择器。
 *
 * 缺失的允许列表（``null``）表示"全部"，未绑定的工作区会话和从未收窄过的
 * 工作区都属于这种情况。
 */
export function useComposerResources(
  workspaceId: string | null,
  workspaces: ChatWorkspaceRegistration[],
): ComposerResourceCatalog {
  const [catalog, setCatalog] = useState<ComposerResourceCatalog>(EMPTY);
  const allowedMcp =
    (workspaceId
      ? workspaces.find((row) => row.workspace_id === workspaceId)?.resources
          ?.mcp
      : null) ?? null;
  // 依赖内容而非数组引用：`workspaces` 在每次会话变化时都会重新拉取，
  // 如果在内容相同的新数组上重新运行，就会连带重新拉取目录。
  const allowedKey = JSON.stringify(allowedMcp);

  useEffect(() => {
    let alive = true;

    function load(resetOnError: boolean) {
      void getWorkspaceResources(workspaceId ?? "")
        .then((remote) => {
          if (!alive) return;
          const selected = JSON.parse(allowedKey) as string[] | null;
          const allowed = selected === null ? null : new Set(selected);
          setCatalog({
            skills: remote.skills ?? [],
            mcp: (remote.mcp ?? []).filter(
              (option) => allowed === null || allowed.has(option.id),
            ),
          });
        })
        .catch(() => {
          // 选择器只是报告没有可选项；未做选择的会话会继承其工作区，
          // 因此这里降级为旧行为，而不是抛出必须由用户关闭的错误。
          // 由刚保存的草稿触发的重新拉取（resetOnError=false）会保留目录
          // 已有的内容，而不是将其清空。
          if (alive && resetOnError) setCatalog(EMPTY);
        });
    }

    load(true);

    // 否则在输入框自身记录中通过草稿卡片批准的技能，
    // 会一直游离于该目录之外，直到页面重新加载。
    const onSaved = () => load(false);
    window.addEventListener(CREATIONS_SAVED_EVENT, onSaved);

    return () => {
      alive = false;
      window.removeEventListener(CREATIONS_SAVED_EVENT, onSaved);
    };
  }, [workspaceId, allowedKey]);

  return catalog;
}
