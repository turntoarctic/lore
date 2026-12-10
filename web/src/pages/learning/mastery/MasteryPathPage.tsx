import { PageBarSlot } from "@/widgets/layout/PageChrome";
import { PageContainer, PAGE_DESCRIPTION_CLASS } from '@/widgets/layout/FeaturePage'
import { scopedUrl } from "@/utils/workspace-scope";
import { MASTERY_HOME, masterySessionRoute as existingMasterySessionRoute, masterySessionsRoute } from "@/utils/learning-routes";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/router/link";
import { useParams, useRouter } from "@/router/navigation";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  PencilRuler,
  Radio,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";

import {
  masteryOpeningScope,
  masteryOpeningMessage,
  masterySessionRoute,
} from "@/utils/mastery-mode";
import { LearnerProfileCard } from "@/widgets/space/learning/LearnerProfileCard";
import { ModuleOutline } from "@/widgets/space/learning/ModuleOutline";
import { ConfirmDialog } from "@/widgets/space/learning/ConfirmDialog";
import { EditTopicRouteDialog } from "@/widgets/space/learning/EditTopicRouteDialog";
import { EditTopicMaterialsDialog } from "@/widgets/space/learning/EditTopicMaterialsDialog";
import { LearningBoard } from "@/widgets/space/learning/LearningBoard";
import {
  topicDisplayName,
  type Translate,
} from "@/widgets/space/learning/format";
import { PathTitle } from "@/widgets/space/learning/PathTitle";
import { MasteryPathCrumb } from "@/widgets/layout/instance-crumbs";
import { ReviewTrail } from "@/widgets/space/learning/ReviewTrail";
import { SessionCamp } from "@/widgets/space/learning/SessionCamp";
import { useMasteryPathActivity } from "@/hooks/useMasteryPathActivity";
import {
  deleteProgress,
  fetchMasteryTopic,
  fetchMasteryTopicSessions,
  fetchLearningBoard,
  fetchMasteryReviewStrategies,
  redoProgress,
  renameProgress,
  setMasteryObjectiveOverride,
  updateMasteryReviewSettings,
  bindMasteryReviewStrategy,
  createMasteryReviewStrategy,
  deleteMasteryReviewStrategy,
  duplicateMasteryReviewStrategy,
  updateMasteryReviewStrategy,
  type MasteryTopic,
  type BoardResult,
  type ReviewStrategyInput,
  type TopicSession,
} from "@/utils/learning-api";
import { setPendingPrompt } from "@/utils/pending-prompt";
import { NEXT_CTA_LABELS, NEXT_LABELS } from "@/widgets/space/learning/next-step-copy";

export default function MasteryPathPage() {
  const params = useParams<{ pathId: string }>();
  const pathId = String(params.pathId || "");
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const zh = Boolean(i18n.language?.toLowerCase().startsWith("zh"));
  const [topic, setTopic] = useState<MasteryTopic | null>(null);
  const [sessions, setSessions] = useState<TopicSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"reset" | "delete" | null>(
    null,
  );
  const [topicView, setTopicView] = useState<"outline" | "board">("outline");
  const [board, setBoard] = useState<BoardResult | null>(null);
  const [boardError, setBoardError] = useState(false);
  const [boardRequestNonce, setBoardRequestNonce] = useState(0);
  const [mutationBusy, setMutationBusy] = useState(false);
  const [retentionBusy, setRetentionBusy] = useState(false);
  const [retentionError, setRetentionError] = useState<string | null>(null);
  const [strategies, setStrategies] = useState<
    Awaited<ReturnType<typeof fetchMasteryReviewStrategies>>["strategies"]
  >([]);
  const [strategiesLoading, setStrategiesLoading] = useState(true);
  const [strategiesError, setStrategiesError] = useState<string | null>(null);
  const [strategyBusy, setStrategyBusy] = useState(false);
  const [strategyError, setStrategyError] = useState<string | null>(null);
  const editorTriggerRef = useRef<HTMLElement | null>(null);
  const materialsTriggerRef = useRef<HTMLElement | null>(null);
  const confirmTriggerRef = useRef<HTMLElement | null>(null);
  const activity = useMasteryPathActivity(pathId || null);

  const openEditor = (trigger: HTMLButtonElement) => {
    editorTriggerRef.current = trigger;
    setEditorOpen(true);
  };

  const openMaterials = (trigger: HTMLButtonElement) => {
    materialsTriggerRef.current = trigger;
    setMaterialsOpen(true);
  };

  const openConfirmation = (
    action: "reset" | "delete",
    trigger: HTMLButtonElement,
  ) => {
    confirmTriggerRef.current = trigger;
    setConfirmAction(action);
  };

  const loadTopic = useCallback(async () => {
    try {
      const next = await fetchMasteryTopic(pathId, { cache: "no-store" });
      setTopic(next);
      setError(null);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("The map could not be loaded"),
      );
    } finally {
      setLoading(false);
    }
  }, [pathId, t]);

  const loadSessions = useCallback(async () => {
    try {
      setSessions(
        await fetchMasteryTopicSessions(pathId, { cache: "no-store" }),
      );
      setSessionsError(false);
    } catch {
      // 保留上次显示的内容。把列表清空会把一次网络抖动
      // 变成“你没有会话”，那是另一种且更令人惊慌的说法。
      setSessionsError(true);
    } finally {
      setSessionsLoading(false);
    }
  }, [pathId]);

  const loadStrategies = useCallback(async () => {
    setStrategiesLoading(true);
    try {
      const result = await fetchMasteryReviewStrategies({
        cache: "no-store",
      });
      setStrategies(result.strategies);
      setStrategiesError(null);
    } catch {
      setStrategiesError(t("Could not load review strategies. Try again."));
    } finally {
      setStrategiesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadStrategies();
  }, [loadStrategies]);

  useEffect(() => {
    void loadTopic();
  }, [activity.revision, loadTopic]);

  useEffect(() => {
    void loadSessions();
  }, [activity.revision, activity.signal, loadSessions]);

  useEffect(() => {
    if (topicView !== "board") return;
    const controller = new AbortController();
    setBoardError(false);
    fetchLearningBoard(pathId, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((result) => setBoard(result))
      .catch(() => {
        if (controller.signal.aborted) return;
        setBoard(null);
        setBoardError(true);
      });
    return () => controller.abort();
  }, [activity.revision, boardRequestNonce, pathId, topicView]);

  useEffect(() => {
    if (!selectedId || !topic) return;
    const stillThere = topic.map.modules.some((module) =>
      module.knowledge_points.some((point) => point.id === selectedId),
    );
    if (!stillThere) setSelectedId(null);
  }, [selectedId, topic]);

  const sourceLabels = useMemo(
    () =>
      topic?.sources.filter((source) => source.kind !== "goal").slice(0, 5) ??
      [],
    [topic],
  );
  const displayName = topic ? topicDisplayName(topic, t) : "";

  const refresh = async () => {
    await Promise.all([loadTopic(), loadSessions()]);
    activity.refresh();
  };

  const handleOverride = async (
    objectiveId: string,
    mastered: boolean,
    note: string,
  ) => {
    const result = await setMasteryObjectiveOverride(
      pathId,
      objectiveId,
      mastered,
      note,
    );
    setTopic((previous) =>
      previous
        ? { ...previous, map: result.map, path_revision: result.path_revision }
        : previous,
    );
    await loadTopic();
  };

  /**
   * 本页其余部分通过活动流里的 revision 计数器来感知变更，而它要在
   * 一个轮询间隔之后才到达。等那么久才能看到刚做的修改，看起来像是
   * 保存失败，所以写入一返回就立刻在本地应用新名称。
   */
  const handleRename = async (name: string) => {
    const saved = await renameProgress(pathId, name);
    setTopic((previous) =>
      previous ? { ...previous, name: saved.name } : previous,
    );
    activity.refresh();
  };

  const handleRetentionChange = async (desiredRetention: number) => {
    setRetentionBusy(true);
    setRetentionError(null);
    try {
      const saved = await updateMasteryReviewSettings(pathId, desiredRetention);
      setTopic(saved);
      activity.refresh();
    } catch {
      setRetentionError(t("Could not save review target. Try again."));
    } finally {
      setRetentionBusy(false);
    }
  };

  const handleStrategyChange = async (templateId: string) => {
    setStrategyBusy(true);
    setStrategyError(null);
    try {
      const saved = await bindMasteryReviewStrategy(pathId, templateId);
      setTopic(saved);
      activity.refresh();
      return true;
    } catch {
      setStrategyError(t("Could not save review strategy. Try again."));
      return false;
    } finally {
      setStrategyBusy(false);
    }
  };

  const handleStrategySave = async (
    input: ReviewStrategyInput,
    templateId?: string,
  ) => {
    setStrategyBusy(true);
    setStrategyError(null);
    try {
      const savedStrategy = templateId
        ? await updateMasteryReviewStrategy(templateId, input)
        : await createMasteryReviewStrategy(input);
      setStrategies((current) => {
        if (templateId) {
          return current.map((strategy) =>
            strategy.template_id === templateId ? savedStrategy : strategy,
          );
        }
        // 目录先列预设，再按最新优先列出自定义策略。
        return [
          ...current.filter((strategy) => strategy.builtin),
          savedStrategy,
          ...current.filter((strategy) => !strategy.builtin),
        ];
      });
      return savedStrategy.template_id;
    } catch (error) {
      setStrategyError(
        error instanceof Error
          ? error.message
          : t("Could not save review strategy. Try again."),
      );
      return null;
    } finally {
      setStrategyBusy(false);
    }
  };

  const handleStrategyDuplicate = async (
    templateId: string,
    name: string,
  ) => {
    setStrategyBusy(true);
    setStrategyError(null);
    try {
      const copy = await duplicateMasteryReviewStrategy(templateId, name);
      const savedTopic = await bindMasteryReviewStrategy(
        pathId,
        copy.template_id,
      );
      setTopic(savedTopic);
      await loadStrategies();
      activity.refresh();
    } catch {
      setStrategyError(t("Could not duplicate review strategy. Try again."));
    } finally {
      setStrategyBusy(false);
    }
  };

  const handleStrategyDelete = async (templateId: string) => {
    setStrategyBusy(true);
    setStrategyError(null);
    try {
      const savedTopic = await bindMasteryReviewStrategy(pathId, "");
      await deleteMasteryReviewStrategy(templateId);
      setTopic(savedTopic);
      await loadStrategies();
      activity.refresh();
    } catch {
      setStrategyError(t("Could not delete review strategy. Try again."));
    } finally {
      setStrategyBusy(false);
    }
  };

  const handleReset = async () => {
    setMutationBusy(true);
    try {
      await redoProgress(pathId);
      setSelectedId(null);
      await refresh();
      setConfirmAction(null);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleDelete = async () => {
    setMutationBusy(true);
    try {
      await deleteProgress(pathId);
      router.replace(scopedUrl(MASTERY_HOME));
    } finally {
      setMutationBusy(false);
    }
  };

  const startBoardTutoring = (knowledgePointName: string) => {
    setPendingPrompt(
      `Please tutor me on: ${knowledgePointName}. Start with a quick check of what I already know, then guide me step by step.`,
      "mastery_path",
    );
    router.push(masterySessionsRoute(pathId));
  };

  const startReview = (objectiveId: string, knowledgePointName: string) => {
    setPendingPrompt(
      masteryOpeningMessage("review", t as Translate, {
        dueTitles: [knowledgePointName],
      }),
      masteryOpeningScope(pathId, "review"),
    );
    setSelectedId(objectiveId);
    router.push(masterySessionRoute(pathId, "review"));
  };

  if (loading && !topic) {
    return (
      <div className="mastery-shell flex h-full items-center justify-center text-[var(--muted-foreground)]">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (!topic) {
    return (
      <div className="mastery-shell flex h-full flex-col items-center justify-center px-6 text-center">
        <Compass className="h-10 w-10 text-[var(--muted-foreground)] opacity-40" />
        <h1 className="mt-4 text-lg font-semibold">
          {t("This map could not be found")}
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{error}</p>
        <Link
          href={scopedUrl(MASTERY_HOME)}
          className="mt-5 text-sm font-medium text-[var(--primary)] hover:underline"
        >
          {t("Back to topics")}
        </Link>
      </div>
    );
  }

  const nextLabel = NEXT_LABELS[topic.next.action];
  // 原因文案按服务器原样返回；只有已知标签属于目录文案。
  const nextCopy = nextLabel ? t(nextLabel.en) : topic.next.reason;
  const progress = topic.map.counts.total
    ? Math.round((topic.map.counts.mastered / topic.map.counts.total) * 100)
    : 0;
  const needsRouteRepair = topic.map.counts.total === 0;
  const nextCta = NEXT_CTA_LABELS[topic.next.action];
  const pendingSessionId =
    topic.next.session_id ||
    sessions.find((session) => session.has_pending_question)?.session_id;
  const continuationSessionId =
    topic.next.action === "answer_pending"
      ? pendingSessionId
      : sessions[0]?.session_id;

  return (
    // 一屏呈现，而不是滚动。目标的仪表盘要回答“我在哪里、接下来
    // 做什么”，一旦答案被折叠到首屏之下，它就不再是答案 —— 复盘计划
    // 曾经被压在完整提纲之下，而拥有许多会话的目标会随着列表增长把
    // 其他内容都挤得失去平衡。因此页面本身从不滚动：身份与下一步
    // 固定不动，下方每个面板在各自框架内滚动。
    //
    // 在 `lg` 以下，各列堆叠、页面正常滚动 —— 手机没有第二列需要
    // 平衡，固定高度的堆叠在那里只会变成三个小小的滚动条。
    <main className="mastery-shell flex h-full flex-col overflow-y-auto [scrollbar-gutter:stable]">
      <PageContainer className="flex flex-none flex-col pb-10 lg:min-h-0 lg:flex-1">
        <MasteryPathCrumb id={pathId} label={displayName} />
        <div className="flex items-center justify-between gap-3">
          <Link
            href={scopedUrl(MASTERY_HOME)}
            className="dt-section-back inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("Learning topics")}
          </Link>
          {/* 目标自身的操作上移到页面栏右上角。 */}
          <PageBarSlot name="actions" className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={(event) => openMaterials(event.currentTarget)}
              className="dt-quiet-button"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("Edit materials")}</span>
            </button>
            <button
              type="button"
              onClick={(event) => openEditor(event.currentTarget)}
              className="dt-quiet-button"
            >
              <PencilRuler className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("Edit modules")}</span>
            </button>
            <details className="relative">
              <summary className="dt-quiet-button is-icon cursor-pointer list-none">
                <MoreHorizontal className="h-4 w-4" />
                <span className="sr-only">{t("More actions")}</span>
              </summary>
              <div className="absolute right-0 z-20 mt-2 w-44 rounded-xl border border-[var(--border)] bg-[var(--popover)] p-1.5 text-xs shadow-xl">
                <button
                  type="button"
                  onClick={(event) =>
                    openConfirmation("reset", event.currentTarget)
                  }
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--accent)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> {t("Reset progress")}
                </button>
                <button
                  type="button"
                  onClick={(event) =>
                    openConfirmation("delete", event.currentTarget)
                  }
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-red-600 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {t("Delete topic")}
                </button>
              </div>
            </details>
          </PageBarSlot>
        </div>

        <header className="dt-page-header mt-2 mb-6 flex flex-col gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              <div className="min-w-0">
                <PathTitle
                  displayName={displayName}
                  storedName={topic.name}
                  onRename={handleRename}
                />
                <p className={PAGE_DESCRIPTION_CLASS}>
                  {topic.metadata.description || topic.metadata.goal}
                </p>
              </div>
            </div>
            {sourceLabels.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {sourceLabels.map((source) => (
                  <span
                    key={source.id}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--muted)] px-2.5 py-1 text-[10px] text-[var(--muted-foreground)]"
                  >
                    <BookOpen className="h-3 w-3" /> {source.label}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <span className="text-[13px] tabular-nums text-[var(--muted-foreground)]">
              {topic.map.counts.mastered}/{topic.map.counts.total}{" "}
              {t("knowledge points")}
            </span>
            <span className="h-3 w-px bg-[var(--border)]" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <div className="h-1 w-24 overflow-hidden rounded-full bg-[var(--muted)]">
                <div
                  className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="text-[13px] font-medium tabular-nums text-[var(--foreground)]">
                {progress}%
              </span>
            </div>
          </div>
        </header>

        <section className="dt-next-up mt-2">
          <div className="flex min-w-0 items-baseline gap-3">
            <span className="shrink-0 text-[12px] text-[var(--muted-foreground)]">
              {t("Next up")}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-medium text-[var(--foreground)]">
                {needsRouteRepair
                  ? t("Design the outline")
                  : topic.next.knowledge_point_name ||
                    t("Celebrate completion")}
              </div>
              <p className="mt-0.5 truncate text-[12px] text-[var(--muted-foreground)]">
                {needsRouteRepair
                  ? t(
                      "This goal has no outline yet. Open a session and the tutor will design one with you.",
                    )
                  : nextCopy}
              </p>
            </div>
          </div>
          {needsRouteRepair ? (
            <button
              type="button"
              onClick={(event) => openEditor(event.currentTarget)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 text-[13px] font-medium text-[var(--primary-foreground)] transition hover:opacity-90"
            >
              <PencilRuler className="h-4 w-4" />
              {t("Add modules")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <Link
              onClick={() => {
                if (topic.next.action === "review") {
                  setPendingPrompt(
                    masteryOpeningMessage("review", t as Translate, {
                      dueTitles: topic.next.knowledge_point_name
                        ? [topic.next.knowledge_point_name]
                        : [],
                    }),
                    masteryOpeningScope(pathId, "review"),
                  );
                }
              }}
              href={
                topic.next.action === "review"
                  ? masterySessionRoute(pathId, "review")
                  : continuationSessionId
                    ? existingMasterySessionRoute(pathId, continuationSessionId)
                    : masterySessionsRoute(pathId)
              }
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 text-[13px] font-medium text-[var(--primary-foreground)] transition hover:opacity-90"
            >
              {nextCta
                ? t(nextCta.en)
                : topic.session_count > 0
                  ? t("Continue learning")
                  : t("Begin first waypoint")}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </section>

        <div className="mt-6 grid flex-none grid-cols-1 items-start gap-7 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-stretch">
          {needsRouteRepair ? (
            // 目标一开始没有提纲：第一个会话正是导师了解学习者并与
            // 其共同设计提纲的地方。手动编写模块仍然可行，但如今它是
            // 兜底手段，而非主路径。
            <section className="dt-panel min-h-72 items-center justify-center p-8 text-center">
              <PencilRuler className="h-9 w-9 text-[var(--mastery-route)]" />
              <h2 className="mt-4 text-lg font-semibold">
                {t("No outline yet")}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-[var(--muted-foreground)]">
                {t(
                  "Open a session and the tutor will read your materials, ask what you already know and how much time you have, then design the outline with you.",
                )}
              </p>
              <Link
                onClick={() =>
                  setPendingPrompt(
                    masteryOpeningMessage("outline", t),
                    masteryOpeningScope(pathId, "outline"),
                  )
                }
                href={masterySessionRoute(pathId, "outline")}
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-foreground)] transition hover:opacity-90"
              >
                {t("Design the outline with the tutor")}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={(event) => openEditor(event.currentTarget)}
                className="mt-3 inline-flex h-9 items-center gap-2 rounded-xl px-3 text-[13px] text-[var(--muted-foreground)] transition hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
              >
                <PencilRuler className="h-3.5 w-3.5" />
                {t("Write the modules myself")}
              </button>
            </section>
          ) : (
            <div className="flex min-h-0 min-w-0 flex-col gap-5 lg:h-full">
              {/* 掌握度目标拥有的三样东西 —— 提纲、复盘计划、会话 ——
                  命名方式一致、层级相同，因此整个页面读起来是一个目标
                  的资产，而不是一张地图外挂着两个小组件。 */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="px-2.5 text-[13px] font-semibold text-[var(--foreground)]">
                  {t("Mastery outline")}
                </h2>
                <div className="flex items-center gap-0.5 rounded-lg bg-[var(--muted)] p-0.5">
                  {(
                    [
                      ["outline", List, t("Outline")],
                      ["board", LayoutGrid, t("Board")],
                    ] as const
                  ).map(([value, Icon, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTopicView(value)}
                      aria-pressed={topicView === value}
                      className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition ${
                        topicView === value
                          ? "bg-[var(--background)] text-[var(--foreground)] shadow-sm"
                          : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
                {topicView === "board" && boardError && (
                  <button
                    type="button"
                    onClick={() => setBoardRequestNonce((nonce) => nonce + 1)}
                    className="text-xs font-medium text-[var(--primary)] hover:underline"
                  >
                    {t("Try again")}
                  </button>
                )}
              </div>
              {/* 提纲是本页最高的那一块，所以由它来滚动。
                  其余内容保持原位。 */}
              <div
                className={`min-h-0 min-w-0 lg:min-h-[260px] lg:flex-1 ${
                  topicView === "board"
                    ? "flex flex-col"
                    : "lg:overflow-y-auto lg:pr-1"
                }`}
              >
                {topicView === "outline" ? (
                <ModuleOutline
                  topic={topic}
                  revision={Math.max(topic.path_revision, activity.revision)}
                  selectedId={selectedId}
                  zh={zh}
                  onSelect={setSelectedId}
                  onOverride={handleOverride}
                />
              ) : board ? (
                <LearningBoard
                  pathId={pathId}
                  modules={board.modules}
                  revision={Math.max(topic.path_revision, activity.revision)}
                  zh={zh}
                  onStartTutoring={startBoardTutoring}
                />
              ) : boardError ? (
                <p className="dt-panel p-6 text-center text-sm text-[var(--muted-foreground)]">
                  {t("The learning board could not be loaded")}
                </p>
              ) : (
                <div className="dt-panel min-h-40 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--muted-foreground)]" />
                </div>
              )}
              </div>
              <ReviewTrail
                key={pathId}
                reviews={topic.reviews}
                desiredRetention={
                  topic.review_settings?.desired_retention ??
                  topic.reviews[0]?.desired_retention ??
                  0.9
                }
                retentionBusy={retentionBusy}
                retentionError={retentionError}
                onRetentionChange={(value) => void handleRetentionChange(value)}
                strategies={strategies}
                selectedStrategyId={
                  topic.review_settings?.strategy?.template_id ?? ""
                }
                strategyLoading={strategiesLoading}
                strategyError={strategiesError ?? strategyError}
                strategyBusy={strategyBusy}
                onStrategyChange={handleStrategyChange}
                onRetryStrategies={strategiesError ? loadStrategies : undefined}
                onStrategySave={handleStrategySave}
                onStrategyDuplicate={handleStrategyDuplicate}
                onStrategyDelete={handleStrategyDelete}
                zh={zh}
                onSelect={(objectiveId) => {
                  setSelectedId(objectiveId);
                  document
                    .getElementById("mastery-outline-start")
                    ?.scrollIntoView({
                      behavior: window.matchMedia(
                        "(prefers-reduced-motion: reduce)",
                      ).matches
                        ? "auto"
                        : "smooth",
                    });
                }}
                onStartReview={startReview}
              />
            </div>
          )}
          <div className="flex min-h-0 min-w-0 flex-col gap-5 lg:h-full">
            <LearnerProfileCard profile={topic.learner_profile} />
            <SessionCamp
              pathId={pathId}
              sessions={sessions}
              loading={sessionsLoading}
              stale={sessionsError}
              onRetry={() => void loadSessions()}
              zh={zh}
            />
          </div>
        </div>
      </PageContainer>
      {materialsOpen && (
        <EditTopicMaterialsDialog
          topic={topic}
          returnFocusRef={materialsTriggerRef}
          onClose={() => setMaterialsOpen(false)}
          onSaved={(next) => {
            setTopic(next);
            setMaterialsOpen(false);
            activity.refresh();
          }}
        />
      )}
      {editorOpen && (
        <EditTopicRouteDialog
          topic={topic}
          returnFocusRef={editorTriggerRef}
          onClose={() => setEditorOpen(false)}
          onSaved={(next) => {
            setTopic(next);
            setSelectedId(null);
            setEditorOpen(false);
            activity.refresh();
          }}
        />
      )}
      {confirmAction === "reset" && (
        <ConfirmDialog
          title={t("Reset learning progress?")}
          description={t(
            "Modules and knowledge points stay. Mastery evidence, pending questions, and review schedules will be cleared.",
          )}
          confirmLabel={t("Confirm reset")}
          cancelLabel={t("Cancel")}
          busy={mutationBusy}
          returnFocusRef={confirmTriggerRef}
          onConfirm={() => void handleReset()}
          onClose={() => setConfirmAction(null)}
        />
      )}
      {confirmAction === "delete" && (
        <ConfirmDialog
          title={t("Permanently delete this topic?")}
          description={t(
            "The map, evidence, review schedule, and linked records will be deleted. This cannot be undone.",
          )}
          confirmLabel={t("Delete permanently")}
          cancelLabel={t("Cancel")}
          destructive
          busy={mutationBusy}
          returnFocusRef={confirmTriggerRef}
          onConfirm={() => void handleDelete()}
          onClose={() => setConfirmAction(null)}
        />
      )}
    </main>
  );
}
