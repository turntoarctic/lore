import { useCallback, useEffect, useState } from "react";
import { browserStorage } from "@/core/storage";

/**
 * 侧面板按存储键持久化的折叠/展开状态。
 *
 * 初始状态始终为 `defaultCollapsed`，使 SSR 与客户端首次渲染一致。
 * 挂载后从 localStorage 水合。
 */
export function useCollapsiblePanel(
  storageKey: string,
  defaultCollapsed = false,
) {
  const [collapsed, setCollapsedState] = useState(defaultCollapsed);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = browserStorage.readRaw(
        "local",
        `panel:${storageKey}:collapsed`,
      );
      if (stored != null) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCollapsedState(stored === "1");
      }
    } catch {
      // localStorage 不可用；保留默认值
    }
  }, [storageKey]);

  const setCollapsed = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setCollapsedState((prev) => {
        const next = typeof value === "function" ? value(prev) : value;
        try {
          if (typeof window !== "undefined") {
            browserStorage.writeRaw(
              "local",
              `panel:${storageKey}:collapsed`,
              next ? "1" : "0",
            );
          }
        } catch {
          // 配额已满 / 隐私模式；忽略
        }
        return next;
      });
    },
    [storageKey],
  );

  const toggle = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, [setCollapsed]);

  return { collapsed, setCollapsed, toggle };
}
