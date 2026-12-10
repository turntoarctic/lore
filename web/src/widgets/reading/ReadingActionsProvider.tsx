import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { effectiveResponseLanguage } from "@/providers/app-shell-storage";
import { fetchAuthStatus } from "@/utils/auth";
import { getOwnLearnerProfile } from "@/utils/profile-api";
import {
  primaryReadingActionRank,
  resolveReadingAgeMode,
  type ReadingAgeMode,
} from "@/utils/reading-age-presentation";
import {
  listReadingExtensions,
  runReadingExtension,
  type ReadingExtensionManifest,
} from "@/utils/reading-api";
import { CHAT_ROUTED_READING_ACTIONS } from "@/utils/reading-passage-prompts";
import { builtInActionLabel } from "./ReadingExtensionBar";
import { useReadAloudSpeech } from "./use-read-aloud-speech";
import {
  ReadingActionsContext,
  type ReadingActionCard,
  type ReadingActionEntry,
  type ReadingActionsValue,
} from "./reading-actions-context";

const MAX_CARDS = 6;

/**
 * 整个工作区的阅读操作：一份目录，一个结果落地之处。
 *
 * 阅读器的选区弹层启动它们，对话伙伴栏展示它们，顶栏的朗读按钮通过它们
 * 发声。此前它们是页面上方一条自持结果的按钮条，学习者按不同按钮时
 * AI 回答会出现在两个不同的地方。
 */
export function ReadingActionsProvider({
  materialId,
  locator,
  onStart,
  children,
}: {
  /** 阅读器中打开的资料；操作针对它执行。 */
  materialId: string | null;
  /** 视口定位符，操作没有自己的选区时使用。 */
  locator: number;
  /** 结果即将到来——工作区会为此打开对话伙伴栏。 */
  onStart?: () => void;
  children: React.ReactNode;
}) {
  const { i18n, t } = useTranslation();
  const [extensions, setExtensions] = useState<ReadingExtensionManifest[]>([]);
  const [ageMode, setAgeMode] = useState<ReadingAgeMode>("default");
  const [cards, setCards] = useState<ReadingActionCard[]>([]);
  const [busyKey, setBusyKey] = useState("");
  const { speak, speaking, stop: stopSpeaking } = useReadAloudSpeech();
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;

  useEffect(() => {
    let active = true;
    void listReadingExtensions()
      .then((rows) => {
        if (active) setExtensions(rows);
      })
      .catch(() => {
        // 没有目录就没有操作；阅读与聊天仍正常工作。
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetchAuthStatus().then(async (status) => {
      const learnerMode =
        status?.preset === "learner" || Boolean(status?.learning_policy);
      if (!learnerMode) return;
      const profile = await getOwnLearnerProfile().catch(() => null);
      if (active) {
        setAgeMode(
          resolveReadingAgeMode({
            learnerMode,
            profileAge: profile?.age,
            policyAgeBand: status?.learning_policy?.age_band,
          }),
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // 卡片回答的是关于某一文档的问题；切换文档后它描述的
  // 是已不在屏幕上的页面。
  useEffect(() => {
    setCards([]);
  }, [materialId]);

  // 阅读器一离开正在朗读的段落就停止语音，
  // 与独立工具栏的承诺一致。
  useEffect(() => stopSpeaking, [locator, materialId, stopSpeaking]);

  const catalogActions = useMemo<ReadingActionEntry[]>(
    () =>
      extensions
        .flatMap((extension) =>
          extension.actions
            .map((action) => {
              const key = `${extension.id}:${action.id}`;
              const builtIn = builtInActionLabel(extension.id, action.id);
              return {
                key,
                extension,
                action,
                label: builtIn ? t(builtIn) : action.label,
                needsSelection: action.requires.includes("selection"),
              };
            }),
        )
        .sort((left, right) => {
          const leftRank = primaryReadingActionRank(left.key);
          const rightRank = primaryReadingActionRank(right.key);
          return (
            (leftRank < 0 ? 3 : leftRank) - (rightRank < 0 ? 3 : rightRank)
          );
        }),
    [extensions, t],
  );

  const actions = useMemo(
    () => catalogActions.filter((entry) => !CHAT_ROUTED_READING_ACTIONS.has(entry.key)),
    [catalogActions],
  );
  const helpActions = useMemo(
    () => catalogActions.filter((entry) =>
      entry.key === "guided_learning:guide" || entry.key === "vocabulary:explain"),
    [catalogActions],
  );

  const run = useCallback<ReadingActionsValue["run"]>(
    async (entry, target = {}) => {
      if (!materialId) return;
      const selection = (target.selection || "").trim();
      const requestedLocator = target.locator ?? locator;
      const speech = entry.key === "read_aloud:read";
      const cardId = `${entry.key}-${Date.now()}`;
      const card: ReadingActionCard = {
        id: cardId,
        key: entry.key,
        label: entry.label,
        quote: selection,
        locator: requestedLocator,
        materialId,
        status: "running",
      };
      const open = (row: ReadingActionCard) => {
        onStartRef.current?.();
        setCards((current) => [...current, row].slice(-MAX_CARDS));
      };
      setBusyKey(entry.key);
      // 朗读除顶栏停止按钮外没有任何可展示的内容，因此只在失败时
      // 才生成卡片——静默会被误读为"成功了"。
      if (!speech) open(card);
      const settle = (patch: Partial<ReadingActionCard>) => {
        if (speech) {
          if (patch.status === "error") open({ ...card, ...patch });
          return;
        }
        setCards((current) =>
          current.map((row) => (row.id === cardId ? { ...row, ...patch } : row)),
        );
      };
      try {
        const responseLocale = effectiveResponseLanguage(i18n.language);
        const next = await runReadingExtension(
          materialId,
          entry.extension.id,
          entry.action.id,
          {
            locator: requestedLocator,
            selection,
            locale: responseLocale,
          },
        );
        if (next.type === "browser_speech") {
          const text = String(next.payload.text || "");
          const played = await speak({
            materialId,
            locator: requestedLocator,
            locale: String(next.payload.locale || responseLocale),
            fallbackText: text,
          });
          if (!played) {
            settle({
              status: "error",
              error: t("No speech voice is available in this browser."),
            });
          }
          return;
        }
        settle({ status: "done", result: next });
      } catch (error) {
        settle({
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setBusyKey((current) => (current === entry.key ? "" : current));
      }
    },
    [i18n.language, locator, materialId, speak, t],
  );

  const dismiss = useCallback((cardId: string) => {
    setCards((current) => current.filter((card) => card.id !== cardId));
  }, []);

  const value = useMemo<ReadingActionsValue>(
    () => ({
      ageMode,
      actions,
      helpActions,
      cards,
      speaking,
      busyKey,
      run,
      stopSpeaking,
      dismiss,
    }),
    [actions, helpActions, ageMode, busyKey, cards, dismiss, run, speaking, stopSpeaking],
  );

  return (
    <ReadingActionsContext.Provider value={value}>
      {children}
    </ReadingActionsContext.Provider>
  );
}
