import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { listLLMOptions } from "@/utils/llm-options";
import {
  INITIAL_LLM_OPTIONS_STATE,
  reduceLLMOptionsState,
} from "@/utils/llm-options-state";
import { createSingleFlight } from "@/utils/single-flight";

interface RefreshOptions {
  force?: boolean;
  /** 后台同步时保持最后一次可用的目录可见。 */
  background?: boolean;
}

/** 独立于聊天页面生命周期掌管模型目录的加载。 */
export function useLLMOptions(loader = listLLMOptions) {
  const [state, dispatch] = useReducer(
    reduceLLMOptionsState,
    INITIAL_LLM_OPTIONS_STATE,
  );
  const latestRequestRef = useRef(0);
  const [loadOptions] = useState(() => createSingleFlight(loader));
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(
    async (options?: RefreshOptions) => {
      const requestId = ++latestRequestRef.current;
      dispatch({
        type: "refresh-started",
        background: options?.background ?? false,
      });

      // 浏览器生命周期事件通常以 focus/pageshow/visibility 事件簇的形式到达。
      // 在这里合并该事件簇，而不改变全局缓存对知识库等变更敏感资源的
      // force 语义。
      try {
        const payload = await loadOptions({ force: options?.force });
        if (!mountedRef.current || requestId !== latestRequestRef.current)
          return;
        dispatch({ type: "refresh-succeeded", payload });
      } catch {
        if (!mountedRef.current || requestId !== latestRequestRef.current)
          return;
        dispatch({ type: "refresh-failed" });
      }
    },
    [loadOptions],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    options: state.options,
    activeDefault: state.activeDefault,
    loading: state.status === "loading",
    error: state.status === "error",
    refresh,
  };
}
