/**
 * GeogebraTabContext — 把消息内"在查看器中打开"的 CTA 桥接到
 * SessionViewerPanel 的命令式 ``openGeogebraTab``。
 *
 * 模式与 QuizFollowupContext 一致（但小得多——没有持久的线程状态）。
 * markdown 渲染器内的 CTA 调用 ``useGeogebraTabOpener()`` 并派发；
 * 聊天页面通过 ``setOpenHandler`` 把控制器 open 处理器接到查看器
 * 面板的 ref 上。
 */

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
} from "react";

export interface GeogebraTabPayload {
  /** 用于标签页去重的稳定 id——相同 script + 标题应映射到同一标签页。 */
  id: string;
  /** 标签条上的显示标签。 */
  title: string;
  /** 原始 ggbscript 内容（GeoGebra 命令，每行一条，可带 `#` 注释）。 */
  script: string;
}

export interface GeogebraTabController {
  /** 在侧边查看器中打开或聚焦一个 GeoGebra 标签页。 */
  openTab(payload: GeogebraTabPayload): void;
  /** 聊天页面在此注册查看器面板的 ``openGeogebraTab``。 */
  setOpenHandler(handler: ((payload: GeogebraTabPayload) => void) | null): void;
}

const GeogebraTabCtx = createContext<GeogebraTabController | null>(null);

export function GeogebraTabProvider({ children }: { children: ReactNode }) {
  // handler 是可变的——聊天页面可以通过 setOpenHandler 替换它，
  // 而不会强制所有消费者重渲染。存入 ref 中，使控制器对象本身
  // 在多次渲染之间保持稳定。
  const handlerRef = useRef<((payload: GeogebraTabPayload) => void) | null>(
    null,
  );

  const openTab = useCallback((payload: GeogebraTabPayload) => {
    const handler = handlerRef.current;
    if (handler) {
      handler(payload);
    } else {
      // 尚未有查看器注册（或页面尚未挂载桥接）。此时 CTA 点击是无操作
      // 而非抛错；用户可在查看器可用后重试。
      console.warn(
        "[GeogebraTabContext] No open handler registered; ignoring openTab()",
      );
    }
  }, []);

  const setOpenHandler = useCallback(
    (handler: ((payload: GeogebraTabPayload) => void) | null) => {
      handlerRef.current = handler;
    },
    [],
  );

  const controller = useMemo<GeogebraTabController>(
    () => ({ openTab, setOpenHandler }),
    [openTab, setOpenHandler],
  );

  return (
    <GeogebraTabCtx.Provider value={controller}>
      {children}
    </GeogebraTabCtx.Provider>
  );
}

/**
 * 供需要打开 GeoGebra 标签页的后代组件使用的 hook。未挂载 Provider 时
 * 返回 ``null``——调用方应将其视为"功能不可用"并优雅降级
 * （例如干脆不渲染该 CTA）。
 */
export function useGeogebraTabOpener(): GeogebraTabController | null {
  return useContext(GeogebraTabCtx);
}
