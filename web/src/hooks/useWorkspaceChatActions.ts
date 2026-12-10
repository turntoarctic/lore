import { useCallback, useEffect, useMemo, useState } from "react";

import { useChatStateAdapter } from "@/modules/chat/ChatStateAdapter";
import { getChatCapability } from "@/modules/capabilities/presentation";
import { useCapabilityCatalog } from "@/modules/capabilities/useCapabilityCatalog";
import { getEnabledOptionalTools } from "@/utils/tools-settings";

/**
 * 让工作区的动作选择与首页保持相同的工具策略。
 *
 * `pinnedCapability` 使工作区只运行一个动作且仅此一个：没有菜单，
 * 并且在挂载时断言该能力，这样即使恢复的会话存储了其他值，
 * 也会打开在正确的循环上。Mastery 使用它——它的界面就是导师，
 * 在那里提供"Chat"选项意味着有两条路到达同一个导师，且无法分辨自己在哪条路上。
 * Reading 不传任何值并保留菜单。
 */
export function useWorkspaceChatActions(
  options: { pinnedCapability?: string } = {},
) {
  const { pinnedCapability } = options;
  const { state, setCapability, setTools } = useChatStateAdapter();
  const { capabilities: catalogCapabilities, isLoading: catalogLoading } =
    useCapabilityCatalog();
  const workspaceCapabilities = useMemo(
    () =>
      pinnedCapability
        ? catalogCapabilities.filter(
            (capability) => capability.value === pinnedCapability,
          )
        : catalogCapabilities,
    [catalogCapabilities, pinnedCapability],
  );
  const [enabledOptionalTools, setEnabledOptionalTools] = useState<
    string[] | null
  >(null);

  const activeValue = pinnedCapability
    ? pinnedCapability
    : workspaceCapabilities.some(
          (capability) => capability.value === (state.activeCapability || ""),
        )
      ? state.activeCapability || ""
      : "";

  // 断言固定的动作而不是假设它：轮次由聊天状态构建，因此存储了其他能力的
  // 会话否则会从一个没有提供任何修改途径的界面发出那个能力。
  useEffect(() => {
    if (!pinnedCapability) return;
    if (state.activeCapability === pinnedCapability) return;
    setCapability(pinnedCapability);
  }, [pinnedCapability, setCapability, state.activeCapability]);
  // 未固定的工作区同理：菜单未提供的动作（Course Study，由课程交接带入）
  // 会显示为 Chat，因此发送 Chat。等待目录加载，否则只有服务端列出的
  // 插件动作会在被识别之前被重置。
  useEffect(() => {
    if (pinnedCapability || catalogLoading) return;
    if ((state.activeCapability || "") === activeValue) return;
    setCapability(activeValue || null);
  }, [
    activeValue,
    catalogLoading,
    pinnedCapability,
    setCapability,
    state.activeCapability,
  ]);
  const activeCapability = useMemo(
    () =>
      workspaceCapabilities.find(
        (capability) => capability.value === activeValue,
      ) ?? getChatCapability(activeValue),
    [activeValue, workspaceCapabilities],
  );
  // 已固定的工作区没有可渲染的菜单。
  const offeredCapabilities = pinnedCapability ? [] : workspaceCapabilities;

  useEffect(() => {
    let cancelled = false;
    void getEnabledOptionalTools()
      .then((tools) => {
        if (!cancelled) setEnabledOptionalTools(tools);
      })
      .catch(() => {
        if (!cancelled) setEnabledOptionalTools([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (enabledOptionalTools === null) return;
    const allowed = new Set<string>(activeCapability.allowedTools);
    const next = enabledOptionalTools.filter((tool) => allowed.has(tool));
    const same =
      next.length === state.enabledTools.length &&
      next.every((tool, index) => tool === state.enabledTools[index]);
    if (!same) setTools(next);
  }, [
    activeCapability.allowedTools,
    enabledOptionalTools,
    setTools,
    state.enabledTools,
  ]);

  const selectCapability = useCallback(
    (value: string) => {
      if (pinnedCapability) return;
      const selected = workspaceCapabilities.find(
        (capability) => capability.value === value,
      );
      const next =
        selected ?? workspaceCapabilities[0] ?? getChatCapability("");
      setCapability(next.value || null);
      if (enabledOptionalTools !== null) {
        const allowed = new Set<string>(next.allowedTools);
        setTools(enabledOptionalTools.filter((tool) => allowed.has(tool)));
      }
    },
    [
      enabledOptionalTools,
      pinnedCapability,
      setCapability,
      setTools,
      workspaceCapabilities,
    ],
  );

  return {
    capabilities: offeredCapabilities,
    activeCapabilityValue: activeValue,
    selectCapability,
  };
}
