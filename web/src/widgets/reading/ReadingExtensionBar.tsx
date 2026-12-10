import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenText,
  Loader2,
  PencilLine,
  Sparkles,
  Square,
  Star,
  Volume2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { effectiveResponseLanguage } from "@/providers/app-shell-storage";
import { fetchAuthStatus } from "@/utils/auth";
import { randomUuid } from "@/utils/random-uuid";
import { getOwnLearnerProfile } from "@/utils/profile-api";
import {
  primaryReadingActionRank,
  readingActionClass,
  resolveReadingAgeMode,
  type ReadingAgeMode,
} from "@/utils/reading-age-presentation";
import {
  listReadingExtensions,
  runReadingExtension,
  submitReadingQuizAnswers,
  type ReadingExtensionManifest,
  type ReadingExtensionResult,
  type ReadingQuizReward,
} from "@/utils/reading-api";
import { useReadingActions } from "./reading-actions-context";
import { useReadAloudSpeech } from "./use-read-aloud-speech";
import Tooltip from "@/core/ui/Tooltip";

type VocabularyTerm = {
  term: string;
  meaning: string;
  usage: string;
};

export type QuizHelpContext = {
  selection?: string;
  locator?: number;
  actions: Array<{
    extension: ReadingExtensionManifest;
    action: ReadingExtensionManifest["actions"][number];
  }>;
};

type QuizQuestion = {
  id?: string;
  prompt: string;
  choices: string[];
  can_answer?: boolean;
};

type TranslationResult = {
  translation: string;
  alternatives: string[];
  note: string;
};

const PRIMARY_ACTION_ICONS = [Volume2, BookOpenText, PencilLine] as const;

type ReadingExtensionBarProps = {
  materialId: string;
  locator: number;
  /**
   * 选区所在的单元（如果有）。
   *
   * `locator` 是*视口*定位符，会随阅读器滚动漂移。服务端会用被告知的单元
   * 文本校验引文，不一致时返回 400，因此选区必须携带自己的定位符。
   */
  selectionLocator?: number;
  selection?: string;
  sessionId?: string | null;
  onError: (message: string) => void;
};

/**
 * 页面上方的操作按钮条。
 *
 * 在阅读工作区内，成人读者不会看到它：同样的操作放在需要的地方
 * ——选区弹层、对话伙伴的工具菜单、顶栏的朗读按钮——结果落在
 * 对话伙伴栏。一条在选中内容前一直灰置的按钮条，加上工具栏与页面之间
 * 自带的结果槽位，成了第三个要去看的地方。低龄学习者保留它：
 * 三个大彩色按钮正是他们布局的核心。
 */
export function ReadingExtensionBar(props: ReadingExtensionBarProps) {
  const shared = useReadingActions();
  if (shared && shared.ageMode === "default") return null;
  return <ExtensionToolbar {...props} />;
}

function ExtensionToolbar({
  materialId,
  locator,
  selectionLocator,
  selection,
  sessionId,
  onError,
}: ReadingExtensionBarProps) {
  const { i18n, t } = useTranslation();
  const [extensions, setExtensions] = useState<ReadingExtensionManifest[]>([]);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<ReadingExtensionResult | null>(null);
  const [resultLocator, setResultLocator] = useState(locator);
  const [ageMode, setAgeMode] = useState<ReadingAgeMode>("default");
  const { speak, speaking, stop: stopSpeaking } = useReadAloudSpeech();

  useEffect(() => {
    let active = true;
    void listReadingExtensions()
      .then((rows) => {
        if (active) setExtensions(rows);
      })
      .catch((error) => {
        if (active) onError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      active = false;
    };
  }, [onError]);

  useEffect(() => {
    let active = true;
    void fetchAuthStatus().then(async (status) => {
      const learnerMode = status?.preset === "learner" || Boolean(status?.learning_policy);
      if (!learnerMode) {
        if (active) setAgeMode("default");
        return;
      }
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

  // 拆成两个 effect，因为它们清理的对象走的是不同的时钟。结果属于文档：
  // 若同样以 `locator` 为键，一次普通滚动就会清掉读者还在阅读的卡片，
  // 因为 `locator` 是由滚动推导的*视口*定位符。
  useEffect(() => {
    setResult(null);
  }, [materialId]);

  // 语音则相反，必须在读者离开正在朗读的段落那一刻停止
  // ——因此这个 effect 保留两个键。
  useEffect(() => stopSpeaking, [locator, materialId, stopSpeaking]);

  const actions = useMemo(
    () =>
      extensions
        .flatMap((extension) => extension.actions.map((action) => ({ extension, action })))
        .sort((left, right) => {
          const leftRank = primaryReadingActionRank(`${left.extension.id}:${left.action.id}`);
          const rightRank = primaryReadingActionRank(`${right.extension.id}:${right.action.id}`);
          return (leftRank < 0 ? 3 : leftRank) - (rightRank < 0 ? 3 : rightRank);
        }),
    [extensions],
  );

  async function run(
    extension: ReadingExtensionManifest,
    action: ReadingExtensionManifest["actions"][number],
  ) {
    const key = `${extension.id}:${action.id}`;
    const requestedLocator = selection?.trim() ? (selectionLocator ?? locator) : locator;
    setBusy(key);
    try {
      const responseLocale = effectiveResponseLanguage(i18n.language);
      const next = await runReadingExtension(materialId, extension.id, action.id, {
        locator: requestedLocator,
        selection: selection || "",
        locale: responseLocale,
      });
      setResult(next);
      setResultLocator(requestedLocator);
      if (next.type === "browser_speech") {
        const text = String(next.payload.text || "");
        const played = await speak({
          materialId,
          locator: requestedLocator,
          locale: String(next.payload.locale || responseLocale),
          fallbackText: text,
        });
        if (!played) {
          onError(t("No speech voice is available in this browser."));
        }
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy("");
    }
  }

  if (actions.length === 0) return null;
  return (
    <>
      <div
        data-reading-presentation={ageMode}
        className="dt-reading-extensions flex shrink-0 gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--muted)_25%,transparent)] px-2.5 py-2"
      >
        {actions.map(({ extension, action }) => {
          const key = `${extension.id}:${action.id}`;
          const needsSelection = action.requires.includes("selection") && !selection?.trim();
          // 用 `busy === key` 而非 `Boolean(busy)`：一个操作可能耗尽整个
          // 服务端超时，期间禁用全部六个按钮与工具栏坏掉无法区分。
          const disabled = busy === key || needsSelection;
          const builtInLabel = builtInActionLabel(extension.id, action.id);
          const primaryRank = primaryReadingActionRank(key);
          const shortLabel =
            ageMode === "early"
              ? primaryRank === 0
                ? "Listen"
                : primaryRank === 1
                  ? "Look up word"
                  : primaryRank === 2
                    ? "Quiz"
                    : null
              : null;
          const Icon =
            (ageMode !== "default" ? PRIMARY_ACTION_ICONS[primaryRank] : null) ?? Sparkles;
          const iconSize = primaryRank >= 0 && ageMode === "early" ? 18 : 14;
          const button = (
            <button
              key={key}
              type="button"
              disabled={disabled}
              aria-label={
                shortLabel && builtInLabel
                  ? `${t(shortLabel)} — ${t(builtInLabel)}`
                  : undefined
              }
              onClick={() => void run(extension, action)}
              className={readingActionClass(ageMode, key)}
            >
              {busy === key ? (
                <Loader2 size={iconSize} className="animate-spin" />
              ) : (
                <Icon size={iconSize} aria-hidden="true" />
              )}
              <span
                className={
                  primaryRank >= 0 && ageMode !== "default"
                    ? "min-w-0 text-center max-sm:break-words sm:whitespace-nowrap"
                    : "truncate text-center"
                }
              >
                {shortLabel ? t(shortLabel) : builtInLabel ? t(builtInLabel) : action.label}
              </span>
            </button>
          );
          if (!needsSelection) return button;
          return (
            <span
              key={key}
              className={
                ageMode === "default"
                  ? "inline-flex min-w-[88px] flex-1 [&>span]:w-full [&>span>button]:w-full"
                  : "inline-flex w-max flex-none max-sm:min-w-0 max-sm:w-0 max-sm:flex-1 [&>span]:w-full [&>span>button]:w-full"
              }
            >
              <Tooltip label={t("Select text in the document first.")}>
                {button}
              </Tooltip>
            </span>
          );
        })}
      </div>
      {speaking ? (
        <div
          role="status"
          className="mx-3 mb-2 flex shrink-0 items-center gap-2 rounded-xl bg-[var(--card)] px-3 py-2 text-xs text-[var(--muted-foreground)] shadow-[var(--dt-shadow-xs,0_0_0_1px_rgba(0,0,0,.06))]"
        >
          <Volume2 size={14} />
          <span>{t("Reading aloud")}</span>
          <span className="ml-auto">
            <Tooltip label={t("Stop reading aloud")}>
              <button
                type="button"
                aria-label={t("Stop reading aloud")}
                onClick={stopSpeaking}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--foreground)] transition hover:bg-[var(--muted)]"
              >
                <Square size={12} fill="currentColor" />
              </button>
            </Tooltip>
          </span>
        </div>
      ) : null}
      {result && result.type !== "browser_speech" ? (
        <ExtensionResult
          result={result}
          materialId={materialId}
          locator={resultLocator}
          helpContext={{ selection, locator: selectionLocator ?? locator, actions }}
          sessionId={sessionId}
          closeLabel={t("Close")}
          onClose={() => setResult(null)}
          onError={onError}
        />
      ) : null}
    </>
  );
}

export function builtInActionLabel(extensionId: string, actionId: string) {
  if (extensionId === "read_aloud" && actionId === "read") {
    return "Read aloud";
  }
  if (extensionId === "guided_learning" && actionId === "guide") {
    return "Guide me";
  }
  if (extensionId === "vocabulary" && actionId === "explain") {
    return "Explain vocabulary";
  }
  if (extensionId === "quiz" && actionId === "start") {
    return "Quiz me";
  }
  if (extensionId === "translation" && actionId === "translate_en") {
    return "Translate to English";
  }
  if (extensionId === "translation" && actionId === "translate_zh") {
    return "Translate to Chinese";
  }
  return "";
}

export function ExtensionResult({
  result,
  materialId,
  locator,
  sessionId,
  closeLabel,
  onClose,
  onError,
  variant = "strip",
  helpContext,
}: {
  result: ReadingExtensionResult;
  materialId: string;
  locator: number;
  sessionId?: string | null;
  closeLabel: string;
  onClose: () => void;
  onError: (message: string) => void;
  /**
   * `strip` 是工具栏下方的横带，自带标题和关闭按钮。
   * `card` 是对话伙伴卡片的主体，其头部已带有这两者。
   */
  variant?: "strip" | "card";
  helpContext?: QuizHelpContext;
}) {
  const questions = Array.isArray(result.payload.questions)
    ? (result.payload.questions as QuizQuestion[])
    : [];
  const items = Array.isArray(result.payload.items) ? result.payload.items.map(String) : [];
  const steps = Array.isArray(result.payload.steps) ? result.payload.steps.map(String) : [];
  const terms: VocabularyTerm[] = Array.isArray(result.payload.terms)
    ? result.payload.terms
        .map((row) => {
          if (typeof row !== "object" || row === null) return null;
          const term = row as Partial<VocabularyTerm>;
          return {
            term: String(term.term || ""),
            meaning: String(term.meaning || ""),
            usage: String(term.usage || ""),
          };
        })
        .filter((row): row is VocabularyTerm => row !== null)
    : [];
  const translation: TranslationResult = {
    translation: String(result.payload.translation || ""),
    alternatives: Array.isArray(result.payload.alternatives)
      ? result.payload.alternatives.map(String)
      : [],
    note: String(result.payload.note || ""),
  };
  const body = String(result.payload.body || result.payload.overview || "");
  const card = variant === "card";
  return (
    <section
      className={
        card
          ? "text-[12.5px] leading-relaxed text-[var(--foreground)] [&>*:first-child]:mt-0"
          : "relative mx-3 mb-2 shrink-0 rounded-xl bg-[var(--card)] px-3 py-3 text-xs text-[var(--foreground)] shadow-[var(--dt-shadow-xs,0_0_0_1px_rgba(0,0,0,.06))]"
      }
    >
      {card ? null : (
        <>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="absolute right-2 top-2 text-[var(--muted-foreground)]"
          >
            <X size={14} />
          </button>
          <h3 className="pr-6 font-semibold">{result.title}</h3>
        </>
      )}
      {result.message ? (
        <p className="mt-1 text-[var(--muted-foreground)]">{result.message}</p>
      ) : null}
      {body ? <p className="mt-2 whitespace-pre-wrap">{body}</p> : null}
      {translation.translation ? (
        <p className="mt-2 whitespace-pre-wrap font-medium">{translation.translation}</p>
      ) : null}
      {translation.note ? (
        <p className="mt-1 text-[var(--muted-foreground)]">{translation.note}</p>
      ) : null}
      {translation.alternatives.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--muted-foreground)]">
          {translation.alternatives.map((alternative, index) => (
            <li key={`${index}-${alternative}`}>{alternative}</li>
          ))}
        </ul>
      ) : null}
      {items.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {items.map((item, index) => (
            <li key={`${index}-${item}`}>{item}</li>
          ))}
        </ul>
      ) : null}
      {steps.length ? (
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {steps.map((step, index) => (
            <li key={`${index}-${step}`}>{step}</li>
          ))}
        </ol>
      ) : null}
      {terms.length ? (
        <dl className="mt-2 space-y-2">
          {terms.map((term, index) => (
            <div
              key={`${index}-${term.term}`}
              className="pt-2.5 first:pt-0"
            >
              <dt className="font-medium">{term.term}</dt>
              <dd className="mt-1 text-[var(--muted-foreground)]">{term.meaning}</dd>
              <dd className="mt-1 text-[var(--muted-foreground)]">{term.usage}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {questions.length ? (
        <QuizQuestions
          key={JSON.stringify([materialId, locator, questions.map((question) => question.id)])}
          helpContext={helpContext}
          questions={questions}
          materialId={materialId}
          locator={locator}
          sessionId={sessionId}
          onError={onError}
        />
      ) : null}
    </section>
  );
}

function QuizQuestions({
  questions,
  materialId,
  locator,
  sessionId,
  onError,
  helpContext,
}: {
  questions: QuizQuestion[];
  materialId: string;
  locator: number;
  sessionId?: string | null;
  onError: (message: string) => void;
  helpContext?: QuizHelpContext;
}) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [verdicts, setVerdicts] = useState<Record<string, boolean>>({});
  const [reward, setReward] = useState<ReadingQuizReward | null>(null);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [helping, setHelping] = useState<Record<string, boolean>>({});
  const pendingSubmissions = useRef<Record<string, { selected: number; id: string }>>({});

  async function persistAnswer(question: QuizQuestion, index: number, choiceIndex: number) {
    const questionId = question.id || `q_${index + 1}`;
    const key = question.id || String(index);
    const pending = pendingSubmissions.current[key];
    const submissionId = pending?.selected === choiceIndex ? pending.id : randomUuid();
    pendingSubmissions.current[key] = { selected: choiceIndex, id: submissionId };
    setSaving((current) => ({ ...current, [key]: true }));
    try {
      const results = await submitReadingQuizAnswers(materialId, {
        locator,
        session_id: sessionId || "",
        submission_id: submissionId,
        answers: [{ question_id: questionId, selected_index: choiceIndex }],
      });
      const verdict = results.answers.find((item) => item.question_id === questionId);
      if (!verdict) throw new Error(t("Failed to save answer. Please try again."));
      setAnswers((current) => ({ ...current, [key]: choiceIndex }));
      setVerdicts((current) => ({ ...current, [key]: verdict.is_correct }));
      setReward(results.reward ?? null);
      delete pendingSubmissions.current[key];
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving((current) => ({ ...current, [key]: false }));
    }
  }

  return (
    <>
      {questions.map((question, index) => {
        const key = question.id || String(index);
        const selected = answers[key];
        if (question.can_answer !== true) {
          return (
            <div key={key} className="mt-3">
              <p className="font-medium">{question.prompt}</p>
              <ol className="mt-1 list-inside list-[upper-alpha] space-y-0.5 text-[var(--muted-foreground)]">
                {question.choices.map((choice) => (
                  <li key={choice}>{choice}</li>
                ))}
              </ol>
            </div>
          );
        }
        return (
          <fieldset key={key} className="mt-3">
            <legend className="font-medium">{question.prompt}</legend>
            <div className="mt-1 grid gap-1">
              {question.choices.map((choice, choiceIndex) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={selected === choiceIndex}
                  disabled={Boolean(saving[key] || helping[key])}
                  onClick={() => {
                    void persistAnswer(question, index, choiceIndex);
                  }}
                  className="rounded-md bg-[var(--muted)]/50 px-2 py-1.5 text-left text-[var(--muted-foreground)] transition hover:bg-[var(--muted)] aria-pressed:bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] aria-pressed:text-[var(--foreground)]"
                >
                  {String.fromCharCode(65 + choiceIndex)}. {choice}
                </button>
              ))}
            </div>
            {question.id && helpContext ? (
              <QuestionHelp
                questionId={question.id}
                materialId={materialId}
                locator={locator}
                context={helpContext}
                disabled={Boolean(saving[key])}
                onBusyChange={(busy) => setHelping((current) => ({ ...current, [key]: busy }))}
                onError={onError}
              />
            ) : null}
            {selected !== undefined ? (
              <p
                role="status"
                className={`mt-1 font-medium ${
                  verdicts[key]
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {verdicts[key] ? t("Correct") : t("Incorrect")}
              </p>
            ) : null}
          </fieldset>
        );
      })}
      {reward ? (
        <p
          role="status"
          className="mt-3 flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-400"
        >
          <Star size={14} fill="currentColor" aria-hidden="true" />
          {t("Quiz stars: {{count}}", { count: reward.stars })}
        </p>
      ) : null}
    </>
  );
}

function QuestionHelp({
  questionId, materialId, locator, context, disabled, onBusyChange, onError,
}: {
  questionId: string;
  materialId: string;
  locator: number;
  context: QuizHelpContext;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [result, setResult] = useState<ReadingExtensionResult | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const active = useRef(true);
  const requests = useRef(new Map<string, string>());
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const actions = context.actions.filter(({ extension, action }) =>
    (extension.id === "guided_learning" && action.id === "guide") ||
    (extension.id === "vocabulary" && action.id === "explain"),
  );
  if (!actions.length) return null;
  const hasSelection = Boolean(context.selection?.trim()) && context.locator === locator;

  async function requestHelp(entry: QuizHelpContext["actions"][number]) {
    if (busyRef.current || disabled || !hasSelection) return;
    const selection = context.selection || "";
    const locale = effectiveResponseLanguage(i18n.language);
    const requestKey = JSON.stringify([entry.extension.id, entry.action.id, selection, locale]);
    const requestId = requests.current.get(requestKey) || randomUuid();
    requests.current.set(requestKey, requestId);
    busyRef.current = true;
    setBusy(true);
    onBusyChange(true);
    try {
      const next = await runReadingExtension(materialId, entry.extension.id, entry.action.id, {
        locator, selection, locale, question_id: questionId, help_request_id: requestId,
      });
      if (!active.current) return;
      const receipt = next.quiz_help;
      if (!receipt || receipt.question_id !== questionId ||
          !Number.isInteger(receipt.hints_used) || receipt.hints_used < 1 ||
          (next.type !== "card" && next.type !== "feedback")) {
        throw new Error(t("Failed to record help. Please try again."));
      }
      requests.current.delete(requestKey);
      setCount((previous) => Math.max(previous, receipt.hints_used));
      setResult(next);
    } catch (error) {
      if (active.current) onError(error instanceof Error ? error.message : String(error));
    } finally {
      if (active.current) {
        busyRef.current = false;
        setBusy(false);
        onBusyChange(false);
      }
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((entry) => (
          <button
            key={`${entry.extension.id}:${entry.action.id}`}
            type="button"
            disabled={disabled || busy || !hasSelection}
            onClick={() => { void requestHelp(entry); }}
            className="rounded-md border border-[var(--border)] px-2 py-1 text-xs disabled:opacity-50"
          >
            {entry.extension.id === "guided_learning" ? t("Guide me") : t("Explain vocabulary")}
          </button>
        ))}
      </div>
      {!hasSelection ? <p className="text-xs text-[var(--muted-foreground)]">{t("Select text from this question's reading section first.")}</p> : null}
      {busy ? <p role="status">{t("Working on it…")}</p> : null}
      {count > 0 ? <p role="status">{t("Recorded help: {{count}}", { count })}</p> : null}
      {result ? (
        <ExtensionResult
          variant="card" result={result} materialId={materialId} locator={locator}
          closeLabel={t("Close")} onClose={() => setResult(null)} onError={onError}
        />
      ) : null}
    </div>
  );
}
