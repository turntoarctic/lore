/** Chat runtime (DeepTutor 的 ChatRuntimeProvider 精简版):
 *  侧栏会话列表与聊天页共享的会话态。列表由 Provider 持有;
 *  聊天页在 done 事件后 bump refresh token,侧栏静默换新列表。 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ConversationInfo } from "../contracts";
import { listConversations } from "../pages/chat/api";

interface ChatRuntimeValue {
  conversations: ConversationInfo[] | null; // null = 首次加载中
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  /** 当前活跃会话是否正在流式回复(行内转圈用) */
  streaming: boolean;
  setStreaming: (value: boolean) => void;
  /** 聊天页在流结束后调用,触发侧栏静默刷新 */
  bumpRefresh: () => void;
  refresh: () => void;
}

const ChatRuntimeContext = createContext<ChatRuntimeValue | null>(null);

export function ChatRuntimeProvider({
  workspaceId,
  children,
}: {
  workspaceId: string | null;
  children: ReactNode;
}) {
  const [conversations, setConversations] = useState<ConversationInfo[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const loadedOnce = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (!workspaceId) {
      setConversations(null);
      loadedOnce.current = false;
      return;
    }
    if (!loadedOnce.current) setConversations(null); // 首次:骨架
    listConversations(workspaceId)
      .then((items) => {
        if (cancelled) return;
        setConversations(items);
        loadedOnce.current = true;
      })
      .catch(() => {
        if (!cancelled) {
          setConversations([]);
          loadedOnce.current = true;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, refreshToken]);

  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);
  const bumpRefresh = refresh;

  return (
    <ChatRuntimeContext.Provider
      value={{
        conversations,
        activeId,
        setActiveId,
        streaming,
        setStreaming,
        bumpRefresh,
        refresh,
      }}
    >
      {children}
    </ChatRuntimeContext.Provider>
  );
}

export function useChatRuntime(): ChatRuntimeValue {
  const value = useContext(ChatRuntimeContext);
  if (!value) throw new Error("useChatRuntime must be used within ChatRuntimeProvider");
  return value;
}