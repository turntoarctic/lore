import { useCallback, useEffect, useRef, useState } from "react";

import {
  listImaKnowledgeBases,
  probeImaKnowledgeBase,
  type ImaProbe,
} from "@/modules/knowledge/api/catalog";
import { getImaConfig } from "@/modules/knowledge/api/engines";
import {
  canConnectIma,
  emptyImaLookupState,
  mergeImaKnowledgeBases,
  nextAutoName,
  type ImaConnectionMode,
  type ImaKnowledgeBaseOption,
  type ImaLookupState,
} from "@/utils/ima-connection";

interface UseImaConnectionOptions {
  name: string;
  onNameChange: (name: string) => void;
  onError: (error: string | null) => void;
  /** 当 IMA 来源正是正在填写的那个时为 true。 */
  active: boolean;
}

export interface ImaConnectionController {
  /** 引擎页面是否持有账号凭据对。 */
  accountConfigured: boolean;
  /** 当该知识库改为自带凭据时为 true。 */
  useOwnCredentials: boolean;
  setUseOwnCredentials: (value: boolean) => void;
  clientId: string;
  setClientId: (value: string) => void;
  apiKey: string;
  setApiKey: (value: string) => void;
  mode: ImaConnectionMode;
  setMode: (value: ImaConnectionMode) => void;
  manualKnowledgeBaseId: string;
  setManualKnowledgeBaseId: (value: string) => void;
  lookup: ImaLookupState;
  manualProbe: ImaProbe | null;
  /** 凭据可解析——来自本表单或来自账号凭据对。 */
  credentialsReady: boolean;
  canSubmit: boolean;
  knowledgeBaseId: string;
  /** 要发送的内容：为空表示"使用服务端存储的账号凭据对"。 */
  submittedClientId: string;
  submittedApiKey: string;
  reset: () => void;
  load: (reset: boolean) => Promise<void>;
  select: (item: ImaKnowledgeBaseOption) => void;
  probe: () => Promise<void>;
}

/** 在模态框 UI 之外掌管涉及凭据的 IMA 连接流程。 */
export function useImaConnection({
  name,
  onNameChange,
  onError,
  active,
}: UseImaConnectionOptions): ImaConnectionController {
  const [accountConfigured, setAccountConfigured] = useState(false);
  const [useOwnCredentials, setUseOwnCredentials] = useState(false);
  const [clientId, setClientId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [mode, setMode] = useState<ImaConnectionMode>("automatic");
  const [manualKnowledgeBaseId, setManualKnowledgeBaseId] = useState("");
  const [lookup, setLookup] = useState(emptyImaLookupState);
  const [manualProbe, setManualProbe] = useState<ImaProbe | null>(null);
  const requestVersionRef = useRef(0);

  // 只有当用户确实位于该来源时才读取账号凭据对，
  // 因而为任何其他引擎打开模态框不产生额外开销。
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    getImaConfig()
      .then((config) => {
        if (cancelled) return;
        setAccountConfigured(config.configured);
        // 没有账号凭据对就无继承可用，因此表单改为要求填写，
        // 而不是提供选择。
        if (!config.configured) setUseOwnCredentials(true);
      })
      .catch(() => {
        if (!cancelled) setUseOwnCredentials(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  // 实际发送到网络的内容：为空即告诉服务端自行解析账号凭据对，
  // 因此已存储的密钥永远不会在浏览器间往返。
  const submittedClientId = useOwnCredentials ? clientId.trim() : "";
  const submittedApiKey = useOwnCredentials ? apiKey.trim() : "";
  const credentialsReady = useOwnCredentials
    ? Boolean(clientId.trim() && apiKey.trim())
    : accountConfigured;

  const reset = useCallback(() => {
    requestVersionRef.current += 1;
    setClientId("");
    setApiKey("");
    setMode("automatic");
    setManualKnowledgeBaseId("");
    setLookup(emptyImaLookupState());
    setManualProbe(null);
    onError(null);
  }, [onError]);

  const invalidateLookup = useCallback(() => {
    requestVersionRef.current += 1;
    setLookup((current) => ({
      ...emptyImaLookupState(),
      lastAutoName: current.lastAutoName,
    }));
    setManualProbe(null);
    onError(null);
  }, [onError]);

  const changeUseOwnCredentials = useCallback(
    (value: boolean) => {
      setUseOwnCredentials(value);
      invalidateLookup();
    },
    [invalidateLookup],
  );

  const changeClientId = useCallback(
    (value: string) => {
      setClientId(value);
      invalidateLookup();
    },
    [invalidateLookup],
  );

  const changeApiKey = useCallback(
    (value: string) => {
      setApiKey(value);
      invalidateLookup();
    },
    [invalidateLookup],
  );

  const changeMode = useCallback(
    (value: ImaConnectionMode) => {
      setMode(value);
      invalidateLookup();
    },
    [invalidateLookup],
  );

  const changeManualKnowledgeBaseId = useCallback(
    (value: string) => {
      setManualKnowledgeBaseId(value);
      invalidateLookup();
    },
    [invalidateLookup],
  );

  const load = useCallback(
    async (resetPage: boolean) => {
      if (!credentialsReady) return;

      const version = ++requestVersionRef.current;
      const cursor = resetPage ? "" : lookup.nextCursor;
      onError(null);
      setLookup((current) =>
        resetPage
          ? {
              ...emptyImaLookupState(),
              status: "loading",
              isEnd: false,
              lastAutoName: current.lastAutoName,
            }
          : { ...current, status: "loading" },
      );
      try {
        const page = await listImaKnowledgeBases({
          clientId: submittedClientId,
          apiKey: submittedApiKey,
          cursor,
          limit: 20,
        });
        if (requestVersionRef.current !== version) return;
        setLookup((current) => {
          const knowledgeBases = mergeImaKnowledgeBases(
            resetPage ? [] : current.knowledgeBases,
            page.knowledge_bases,
          );
          return {
            ...current,
            status: knowledgeBases.length > 0 ? "ready" : "empty",
            knowledgeBases,
            selectedId: resetPage ? "" : current.selectedId,
            nextCursor: page.next_cursor,
            isEnd: page.is_end,
            manualVerification: null,
          };
        });
      } catch (error) {
        if (requestVersionRef.current !== version) return;
        setLookup((current) => ({
          ...current,
          status: current.knowledgeBases.length > 0 ? "ready" : "error",
        }));
        onError(error instanceof Error ? error.message : String(error));
      }
    },
    [
      credentialsReady,
      lookup.nextCursor,
      onError,
      submittedApiKey,
      submittedClientId,
    ],
  );

  const select = useCallback(
    (item: ImaKnowledgeBaseOption) => {
      const autoFilled = !name.trim() || name === lookup.lastAutoName;
      onNameChange(nextAutoName(name, lookup.lastAutoName, item.name));
      setLookup((current) => ({
        ...current,
        selectedId: item.id,
        lastAutoName: autoFilled ? item.name : current.lastAutoName,
      }));
    },
    [lookup.lastAutoName, name, onNameChange],
  );

  const probe = useCallback(async () => {
    const knowledgeBaseId = manualKnowledgeBaseId.trim();
    if (!credentialsReady || !knowledgeBaseId) return;

    const version = ++requestVersionRef.current;
    onError(null);
    setLookup((current) => ({ ...current, status: "loading" }));
    try {
      const result = await probeImaKnowledgeBase({
        clientId: submittedClientId,
        apiKey: submittedApiKey,
        knowledgeBaseId,
      });
      if (requestVersionRef.current !== version) return;
      setManualProbe(result);
      setLookup((current) => ({
        ...current,
        status: result.ok ? "manual_verified" : "error",
        manualVerification: result.ok
          ? {
              ok: true,
              clientId: submittedClientId,
              apiKey: submittedApiKey,
              knowledgeBaseId,
            }
          : null,
      }));
    } catch (error) {
      if (requestVersionRef.current !== version) return;
      setLookup((current) => ({
        ...current,
        status: "error",
        manualVerification: null,
      }));
      setManualProbe(null);
      onError(error instanceof Error ? error.message : String(error));
    }
  }, [
    credentialsReady,
    manualKnowledgeBaseId,
    onError,
    submittedApiKey,
    submittedClientId,
  ]);

  const canSubmit = canConnectIma({
    mode,
    name,
    clientId: submittedClientId,
    apiKey: submittedApiKey,
    credentialsReady,
    selectedId: lookup.selectedId,
    manualKnowledgeBaseId,
    manualVerification: lookup.manualVerification,
  });

  return {
    accountConfigured,
    useOwnCredentials,
    setUseOwnCredentials: changeUseOwnCredentials,
    clientId,
    setClientId: changeClientId,
    apiKey,
    setApiKey: changeApiKey,
    mode,
    setMode: changeMode,
    manualKnowledgeBaseId,
    setManualKnowledgeBaseId: changeManualKnowledgeBaseId,
    lookup,
    manualProbe,
    credentialsReady,
    canSubmit,
    knowledgeBaseId:
      mode === "automatic" ? lookup.selectedId : manualKnowledgeBaseId.trim(),
    submittedClientId,
    submittedApiKey,
    reset,
    load,
    select,
    probe,
  };
}
