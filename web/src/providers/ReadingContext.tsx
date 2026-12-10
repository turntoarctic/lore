import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  publishAnnotationsChange,
  subscribeToAnnotationsChange,
} from "@/utils/reading-annotation-sync";
import {
  deleteAnnotation as deleteAnnotationApi,
  getMaterial,
  listAnnotations,
  saveAnnotation,
  type AnnotationDraft,
  type AnnotationItem,
  type MaterialDetail,
  type MaterialInfo,
} from "@/utils/reading-api";
import {
  setReadingMaterial,
  setReadingViewport,
} from "@/utils/reading-turn-state";

/**
 * 当前打开的文档及其标注，由聊天页面之上的层持有。
 *
 * 这个 Provider 位于工作区布局中，而不是聊天页面内部——这个位置正是关键：
 * 发送会话的第一条消息会把 URL 从 `/chat` 变为 `/chat/<id>`，从而重挂载
 * 页面组件。放在阅读窗格内部的状态随之销毁，文档在用户提出第一个问题的
 * 瞬间就消失了。布局能跨越这次导航保持存活——这也正是聊天运行时也放在
 * 那里的原因。
 *
 * 视口（滚动位置、选区）刻意不作为状态：它在每次滚动时都变化，且没有任何
 * 渲染依赖它，因此直接写入 `reading-turn-state` 的模块单元格，在轮次发送
 * 时读取一次。把它挡在本 Provider 之外，正是滚动 PDF 不会重渲染消息列表
 * 的原因。
 */
export interface ReadingContextValue {
  material: MaterialDetail | null;
  annotations: AnnotationItem[];
  loading: boolean;
  /** 值得展示给用户的最近一次失败；由 `dismissError` 清除。 */
  error: string | null;
  openMaterial: (
    candidate: MaterialDetail | MaterialInfo | string,
  ) => Promise<boolean>;
  closeMaterial: () => void;
  /** 以乐观更新的方式插入或更新一条标注。 */
  saveMark: (
    draft: AnnotationDraft,
    optimistic: AnnotationItem,
  ) => Promise<boolean>;
  /**
   * 以乐观更新的方式移除一条标注。
   *
   * 删除失败时 resolve `false`，供批量调用方计数；此时该行已回滚，
   * 错误提示也已设置。
   */
  removeMark: (annotation: AnnotationItem) => Promise<boolean>;
  /** 接受智能体刚刚创建的标注（经工具结果到达）。 */
  mergeMark: (annotation: AnnotationItem) => void;
  dismissError: () => void;
  setError: (message: string) => void;
  /** 上报滚动位置 / 选区。不会触发渲染。 */
  reportViewport: (next: {
    locator?: number;
    selection?: string;
    timeSeconds?: number | null;
  }) => void;
}

const noop = () => {};

const ReadingContext = createContext<ReadingContextValue>({
  material: null,
  annotations: [],
  loading: false,
  error: null,
  openMaterial: async () => false,
  closeMaterial: noop,
  saveMark: async () => false,
  removeMark: async () => false,
  mergeMark: noop,
  dismissError: noop,
  setError: noop,
  reportViewport: noop,
});

export function ReadingProvider({ children }: { children: ReactNode }) {
  const [material, setMaterial] = useState<MaterialDetail | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setErrorState] = useState<string | null>(null);
  // 防止较慢的一次打开在用户已打开其他内容之后才落地。
  const openTokenRef = useRef(0);
  const annotationScopeRef = useRef(0);
  // 已发出写入但尚未得到确认的 id。在集合非空期间到达的刷新必须合并，
  // 而不是替换。
  const pendingWritesRef = useRef<Set<string>>(new Set());
  // 在途写入的 resolver，以乐观 id 为键。在服务器知道真实 id 之前，
  // 一行无法被删除，因此 `removeMark` 先等待写入完成，再删除服务器
  // 实际创建的那一行。
  const pendingResolversRef = useRef<
    Map<string, Set<(createdId: string | null) => void>>
  >(new Map());
  // 最新列表，供回调在 await 之后读取而不会闭包引用过期渲染。
  const annotationsRef = useRef<AnnotationItem[]>([]);
  useEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);
  // 本标签页已删除但服务器尚未确认的 id。在 DELETE 在途期间到达的刷新
  // 仍会列出它们；没有这个墓碑记录，该行会回来并一直留着。
  const deletedIdsRef = useRef<Set<string>>(new Set());
  // 最新刷新获胜。每个 GET 都领取一个编号；只有发出的最大编号的响应
  // 才允许生效，否则较旧的列表可能最后落地并覆盖较新的列表。
  const refreshSeqRef = useRef(0);
  // 本标签页每次修改自己的列表时递增。在本地写入之前开始的 GET 携带
  // 的快照早于该写入，应用它会把阅读器眼见保存成功的标注丢掉。
  const localMutationSeqRef = useRef(0);
  useEffect(() => () => {
    openTokenRef.current += 1;
    annotationScopeRef.current += 1;
  }, []);

  // 把打开的文档镜像到轮次状态单元格——聊天发送时读取的就是它。
  // 用一个 effect 而不是把写入散落在各 mutator 中，两者就永远不会
  // 不一致。
  useEffect(() => {
    setReadingMaterial(
      material?.material_id ?? null,
      material?.revision ?? null,
    );
  }, [material]);

  const openMaterial = useCallback(
    async (candidate: MaterialDetail | MaterialInfo | string) => {
      const token = ++openTokenRef.current;
      setLoading(true);
      setErrorState(null);
      try {
        const detail =
          typeof candidate === "string"
            ? await getMaterial(candidate)
            : "outline" in candidate
              ? (candidate as MaterialDetail)
              : await getMaterial(candidate.material_id);
        if (token !== openTokenRef.current) return false;
        const marks = await listAnnotations(detail.material_id);
        if (token !== openTokenRef.current) return false;
        annotationScopeRef.current += 1;
        // 墓碑与 pending id 都属于之前打开的文档；带进下一个文档会
        // 误隐藏无关的行。
        deletedIdsRef.current.clear();
        pendingWritesRef.current.clear();
        setMaterial(detail);
        setAnnotations(marks);
        return true;
      } catch (caught) {
        if (token !== openTokenRef.current) return false;
        setErrorState(
          caught instanceof Error
            ? caught.message
            : "This document could not be opened.",
        );
        return false;
      } finally {
        if (token === openTokenRef.current) setLoading(false);
      }
    },
    [],
  );

  const closeMaterial = useCallback(() => {
    // 递增 token，使仍在途的打开无法把文档复活回来。
    openTokenRef.current += 1;
    annotationScopeRef.current += 1;
    deletedIdsRef.current.clear();
    pendingWritesRef.current.clear();
    setMaterial(null);
    setAnnotations([]);
    setErrorState(null);
    setReadingViewport({ locator: 0, selection: "" });
  }, []);

  const materialId = material?.material_id ?? null;

  /**
   * 重新读取标注并把服务器的结果合并进列表。
   *
   * 同一文档的两个标签页各自持有自己的副本，因此在一个标签页保存的
   * 标注在另一个里不可见——而且从第二个标签页做出的编辑会覆盖第一个
   * 标签页对其余内容的过期视图。通过常规 API 重读（而不是信任广播
   * 载荷）意味着结果就是服务器实际持有的内容。
   *
   * 刻意不做乐观更新：另一个标签页的修改不是本阅读器做出的，因此它
   * 应该以一个确定的列表形式到达，而不是猜测。
   *
   * 仅当响应被应用时 resolve `true`。被取代的读取、与本地修改发生
   * 竞争的读取、以及失败的请求都 resolve `false`；保存与删除的回滚
   * 需要这个答案来决定是否必须回退到各自捕获的行。
   */
  const refreshMarks = useCallback((): Promise<boolean> => {
    if (!materialId) return Promise.resolve(false);
    const seq = ++refreshSeqRef.current;
    const scope = annotationScopeRef.current;
    const mutation = localMutationSeqRef.current;
    return listAnnotations(materialId)
      .then((rows) => {
        // 文档可能在此请求在途期间被关闭或切换；过期的响应不得重新
        // 填充列表。
        if (scope !== annotationScopeRef.current) return false;
        // 已有更新的刷新在路上，它的答案才是较新的。让这个较旧的列表
        // 落地会覆盖它。
        if (seq !== refreshSeqRef.current) return false;
        // 本地列表在本 GET 开始之后发生了变化。该快照早于那个变化——
        // 不包含某次创建，却仍列出某次删除——因此丢弃它，从确定后的
        // 状态重新读取。
        if (mutation !== localMutationSeqRef.current) return refreshMarks();
        // 快照下本响应必须尊重的本地效果，使判定针对的正是响应实际
        // 竞争的那个状态。
        const deleted = new Set(deletedIdsRef.current);
        const pending = new Set(pendingWritesRef.current);
        setAnnotations((current) => {
          // 我们的一次写入仍在途中：保留这些行。直接替换列表会永久
          // 丢掉一条全新标注，因为随后的 PUT 按乐观 id 映射，而该 id
          // 刚被刷新移除了。
          const keep = current.filter((row) => pending.has(row.annotation_id));
          return [
            ...rows.filter((row) => !deleted.has(row.annotation_id) && !keep.some((k) => k.annotation_id === row.annotation_id)),
            ...keep.filter((row) => !deleted.has(row.annotation_id)),
          ];
        });
        return true;
      })
      .catch(() => {
        // 失败的刷新不动本地列表；下一次写入或下一次打开会重新同步。
        return false;
      });
  }, [materialId]);

  const saveMark = useCallback(
    async (draft: AnnotationDraft, optimistic: AnnotationItem) => {
      const materialId = material?.material_id;
      if (!materialId) return false;
      const token = openTokenRef.current;
      // 从这里开始，本标签页的列表不同于任何已在途的 GET。
      localMutationSeqRef.current += 1;
      pendingWritesRef.current.add(optimistic.annotation_id);
      // 注册为监听器集合而不是单个槽位：写入仍在途中时可能有删除加入，
      // 两者都必须被告知最终结果。
      const listeners = new Set<(createdId: string | null) => void>();
      pendingResolversRef.current.set(optimistic.annotation_id, listeners);
      const previous = annotations.find(row => row.annotation_id === optimistic.annotation_id);
      setAnnotations(current => previous
        ? current.map(row => row.annotation_id === optimistic.annotation_id ? optimistic : row)
        : [...current, optimistic]);
      try {
        const saved = await saveAnnotation(materialId, draft);
        if (token === openTokenRef.current) setAnnotations(current => current.map(row => row.annotation_id === optimistic.annotation_id ? saved : row));
        pendingWritesRef.current.delete(optimistic.annotation_id);
        for (const listener of pendingResolversRef.current.get(optimistic.annotation_id) ?? []) {
          listener(saved.annotation_id);
        }
        pendingResolversRef.current.delete(optimistic.annotation_id);
        // 已确认的行现在是本标签页列表的一部分；在 PUT 返回之前开始的
        // GET 可能不包含它。
        localMutationSeqRef.current += 1;
        publishAnnotationsChange(materialId);
        return true;
      } catch (caught) {
        // 写入不再是 pending，从此刻起刷新可以把乐观行替换为服务器
        // 实际持有的内容。
        pendingWritesRef.current.delete(optimistic.annotation_id);
        for (const listener of pendingResolversRef.current.get(optimistic.annotation_id) ?? []) {
          listener(null);
        }
        pendingResolversRef.current.delete(optimistic.annotation_id);
        localMutationSeqRef.current += 1;
        if (token !== openTokenRef.current) return false;
        setErrorState(caught instanceof Error ? caught.message : "That annotation could not be saved.");
        // 捕获的行可能已过期：PUT 在途期间另一个标签页可能编辑了这条
        // 标注，刷新可能已经带来了较新的副本——此前被 pending 合并挡在
        // 这里不可见。该行甚至可能已被远端删除（本标签页还在编辑它时）。
        // 重读会询问服务器现在持有什么，由常规合并来裁决：较新的备注
        // 获胜，服务器不再列出的行保持删除状态。
        const reconciled = await refreshMarks();
        if (token !== openTokenRef.current) return false;
        if (!reconciled) {
          // 重读失败（或被取代）：回退到编辑之前捕获的状态。这是协调
          // 前的行为，保留它使一次抖动的 GET 永远不会让阅读器丢掉还能
          // 看见的行。从未到达服务器的新标注会被移除。刻意使用 map 而
          // 不是追加：如果该 id 已经不存在，说明一次更新的刷新已在不含
          // 它的情况下确定了列表，把捕获的行放回去会复活一条远端已删除
          // 的标注。
          setAnnotations(current => previous
            ? current.map(row => row.annotation_id === optimistic.annotation_id ? previous : row)
            : current.filter(row => row.annotation_id !== optimistic.annotation_id));
        }
        return false;
      }
    }, [material, annotations, refreshMarks],
  );

  /** 等待在途的创建；resolve 为真实 id，失败时为 null。 */
  const waitForPendingWrite = useCallback(
    (optimisticId: string): Promise<string | null> => {
      if (!pendingWritesRef.current.has(optimisticId)) {
        return Promise.resolve(optimisticId);
      }
      // `saveMark` 在成功与失败两条路径上都会 resolve 所有已注册的写入，
      // 因此无论 PUT 成败这里都会确定。
      return new Promise<string | null>((resolve) => {
        const listeners = pendingResolversRef.current.get(optimisticId);
        if (!listeners) {
          resolve(optimisticId);
          return;
        }
        listeners.add(resolve);
      });
    },
    [],
  );

  const removeMark = useCallback(
    async (annotation: AnnotationItem): Promise<boolean> => {
      if (!materialId) return false;
      const scope = annotationScopeRef.current;
      // 仍在创建中的一行携带乐观的 `pending-…` id，服务器从未见过它：
      // 删除它会让 DELETE 404，而随后到达的 PUT 会创建真实行，在服务器
      // 上留下一条本标签页已隐藏、且在刷新前不会再显示的标注。先让在途
      // 的写完完成，使删除指向真实 id。
      let target = annotation;
      if (pendingWritesRef.current.has(annotation.annotation_id)) {
        const createdId = await waitForPendingWrite(annotation.annotation_id);
        if (scope !== annotationScopeRef.current) return false;
        if (!createdId) return false;
        const created = annotationsRef.current.find(
          (row) => row.annotation_id === createdId,
        );
        // 写入已落地但该行不在列表中（一次刷新在没有它的情况下确定了
        // 列表）：服务器可能仍持有它，因此还是按 id 删除。
        target = created ?? { ...annotation, annotation_id: createdId };
      }
      const id = target.annotation_id;
      // 请求尚未发出，该行就已从本标签页的列表移除；必须告知任何与之
      // 重叠的 GET，否则它会把该行带回来。
      deletedIdsRef.current.add(id);
      localMutationSeqRef.current += 1;
      setAnnotations((current) => current.filter(
        (row) => row.annotation_id !== id,
      ));
      try {
        await deleteAnnotationApi(materialId, id);
        // 服务器现在已确认删除，墓碑完成了使命。
        deletedIdsRef.current.delete(id);
        localMutationSeqRef.current += 1;
        publishAnnotationsChange(materialId);
        return true;
      } catch {
        // 先清除墓碑：下面这次重读正是必须被允许再次看到该行的请求。
        deletedIdsRef.current.delete(id);
        localMutationSeqRef.current += 1;
        if (scope !== annotationScopeRef.current) return false;
        setErrorState("That annotation could not be removed.");
        // 捕获的行可能已过期：DELETE 在途期间另一个标签页可能编辑了
        // 这条标注，刷新可能已经带来了较新的副本。重读会询问服务器现在
        // 持有什么，并让常规合并把它放回去，这样回滚就不会用旧备注覆盖
        // 较新的备注。
        const reconciled = await refreshMarks();
        if (scope !== annotationScopeRef.current) return false;
        if (!reconciled) {
          // 重读失败（或被取代）：恢复我们移除的那一行，因为缺着它会
          // 隐藏服务器仍持有的标注。这是协调前的行为，作为回退保留，
          // 使一次抖动的 GET 永远不会让阅读器丢掉他们的标注。
          setAnnotations((current) => current.some(
            (row) => row.annotation_id === id,
          ) ? current : [...current, target]);
        }
        return false;
      }
    },
    [materialId, refreshMarks, waitForPendingWrite],
  );

  const mergeMark = useCallback((annotation: AnnotationItem) => {
    if (!annotation?.annotation_id) return;
    // 智能体的标注也是一次本地修改：已在途的 GET 可能还不知道它。
    localMutationSeqRef.current += 1;
    setAnnotations((current) => [
      ...current.filter(
        (row) => row.annotation_id !== annotation.annotation_id,
      ),
      annotation,
    ]);
    // 智能体的标注已由创建它的工具持久化，因此这是对文档标注的真实
    // 修改，其他标签页需要得知——与阅读器保存的标注完全一致。
    if (materialId) publishAnnotationsChange(materialId);
  }, [materialId]);

  /**
   * 另一个标签页报告变更时重读标注。
   *
   * 读取本身位于 `refreshMarks`，保存与删除的回滚也使用它：三者需要
   * 同一个"询问服务器，然后合并"的答案。
   */
  useEffect(() => {
    if (!materialId) return;
    return subscribeToAnnotationsChange(materialId, () => {
      void refreshMarks();
    });
  }, [materialId, refreshMarks]);

  const reportViewport = useCallback(
    (next: {
      locator?: number;
      selection?: string;
      timeSeconds?: number | null;
    }) => setReadingViewport(next),
    [],
  );

  const dismissError = useCallback(() => setErrorState(null), []);
  const setError = useCallback((message: string) => setErrorState(message), []);

  const value = useMemo<ReadingContextValue>(
    () => ({
      material,
      annotations,
      loading,
      error,
      openMaterial,
      closeMaterial,
      saveMark,
      removeMark,
      mergeMark,
      dismissError,
      setError,
      reportViewport,
    }),
    [
      material,
      annotations,
      loading,
      error,
      openMaterial,
      closeMaterial,
      saveMark,
      removeMark,
      mergeMark,
      dismissError,
      setError,
      reportViewport,
    ],
  );

  return (
    <ReadingContext.Provider value={value}>{children}</ReadingContext.Provider>
  );
}

export function useReading(): ReadingContextValue {
  return useContext(ReadingContext);
}
