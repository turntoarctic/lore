/** 题库视图(DT ReviewHome 布局移植:今日复习卡 + 三计数 + 开始复习;
 *  题库/待复习/错题 tabs,错题可一键补练;行内删题;?question= 深链直开
 *  单题复习。复习 runner 见 PracticeSession。 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ClipboardList, FileUp, RotateCcw, Trash2 } from "lucide-react";
import { FeaturePage, PageHeader, pageActionClass } from "@/components/layout/feature-page";
import type { PracticeSummary, QuestionInfo } from "../../contracts";
import { parseDateTime } from "../calendar/api";
import { deleteQuestion, listQuestions, practiceSummary } from "./api";
import GenerateDialog from "./GenerateDialog";
import PracticeSession from "./PracticeSession";

/** App.tsx 把当前工作区落在 localStorage("lore-ws");本页路由元素无 props,
 *  从同一键读。工作区中途切换时本页不重挂,读完即用。 */
const readWorkspaceId = () => localStorage.getItem("lore-ws") ?? "";

/** 与后端 due 谓词一致:从未排期或下次复习时间已到 */
const isDue = (q: QuestionInfo) =>
  !q.next_due || parseDateTime(q.next_due).getTime() <= Date.now();

export default function PracticePage() {
  const { t } = useTranslation();
  const [workspaceId] = useState(readWorkspaceId);
  const [summary, setSummary] = useState<PracticeSummary | null>(null);
  const [questions, setQuestions] = useState<QuestionInfo[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"bank" | "due" | "mistakes">("bank");
  const [session, setSession] = useState<QuestionInfo[] | null>(null);
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [items, counts] = await Promise.all([
        listQuestions(workspaceId),
        practiceSummary(workspaceId),
      ]);
      setQuestions(items);
      setSummary(counts);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [workspaceId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 今日复习数定时刷新(60s),页面聚焦时立即刷一次(DT ReviewHome 同款)
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 60000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // 单题深链:?question=<id> 直开该题复习(会话关闭后清参)
  useEffect(() => {
    const questionId = new URLSearchParams(window.location.search).get("question");
    if (!questionId || questions === null) return;
    const target = questions.find((q) => q.id === questionId);
    if (target) setSession([target]);
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions]);

  const dueQuestions = (questions ?? []).filter(isDue);
  const mistakeIds = new Set(summary?.mistake_ids ?? []);
  const mistakeQuestions = (questions ?? []).filter((q) => mistakeIds.has(q.id));

  const startReview = () => {
    if (dueQuestions.length === 0) {
      setNotice(t("practice.caught_up"));
      return;
    }
    setNotice("");
    setSession(dueQuestions);
  };

  const onGenerated = (items: QuestionInfo[]) => {
    setGenerating(false);
    if (items.length > 0) setQuestions((prev) => [...items, ...(prev ?? [])]);
    setNotice(t("practice.generate_done", { count: items.length }));
    void refresh();
  };

  const visible =
    questions === null
      ? null
      : tab === "due"
        ? dueQuestions
        : tab === "mistakes"
          ? mistakeQuestions
          : questions;

  return (
    <FeaturePage>
      <PageHeader
        icon={ClipboardList}
        title={t("practice.title")}
        description={t("practice.description")}
        meta={<span>{t("practice.meta_count", { count: summary?.total ?? 0 })}</span>}
        action={
          !session && (
            <button
              type="button"
              onClick={() => {
                setNotice("");
                setGenerating(true);
              }}
              className={pageActionClass("secondary")}
            >
              <FileUp size={14} />
              {t("practice.generate")}
            </button>
          )
        }
      />

      {session ? (
        <PracticeSession
          workspaceId={workspaceId}
          questions={session}
          onClose={() => {
            setSession(null);
            void refresh();
          }}
        />
      ) : (
        <>
          {error && (
            <div role="alert" className="mb-4 rounded-lg bg-destructive/5 p-3 text-sm text-destructive">
              {error}
              <button type="button" onClick={() => void refresh()} className="ml-3 underline">
                {t("practice.retry")}
              </button>
            </div>
          )}
          {notice && (
            <p role="status" className="mb-4 flex items-center gap-2 text-sm text-emerald-600">
              <Check size={15} />
              {notice}
            </p>
          )}

          {/* 今日复习卡(参考 ReviewHome:大数字 + 开始按钮 + 三计数条) */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card" aria-labelledby="practice-today">
            <div className="border-b border-border px-6 py-4">
              <h2 id="practice-today" className="text-sm font-semibold">
                {t("practice.today")}
              </h2>
            </div>
            <div className="flex flex-col justify-between gap-6 px-6 py-8 sm:flex-row sm:items-center sm:px-8">
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="text-5xl font-semibold tracking-tight tabular-nums">
                    {summary?.due ?? "—"}
                  </span>
                  <span className="text-sm text-muted-foreground">{t("practice.due_ready")}</span>
                </div>
                <p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground">
                  {t("practice.due_hint")}
                </p>
              </div>
              <button
                type="button"
                onClick={startReview}
                disabled={!summary || summary.due === 0}
                className={"h-11 shrink-0 px-6 " + pageActionClass("primary")}
              >
                {t("practice.start_review")}
              </button>
            </div>
            <div className="grid grid-cols-3 divide-x divide-border border-t border-border bg-muted/20 px-2 py-4">
              {[
                { label: t("practice.summary_total"), count: summary?.total },
                { label: t("practice.summary_due"), count: summary?.due },
                { label: t("practice.summary_mistakes"), count: summary?.mistakes },
              ].map((cell) => (
                <div key={cell.label} className="px-4 text-center">
                  <span className="block text-lg font-medium tabular-nums">
                    {cell.count ?? "—"}
                  </span>
                  <span className="text-xs text-muted-foreground">{cell.label}</span>
                </div>
              ))}
            </div>
          </section>

          {/* 题库 / 待复习 / 错题 tabs(错题 = 最新一次作答为「再来」) */}
          <div className="mt-8 flex items-center gap-1" role="tablist" aria-label={t("practice.title")}>
            {(
              [
                { key: "bank", labelKey: "practice.tab_bank", count: questions?.length },
                { key: "due", labelKey: "practice.tab_due", count: dueQuestions.length },
                { key: "mistakes", labelKey: "practice.tab_mistakes", count: mistakeQuestions.length },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => setTab(item.key)}
                className={
                  "rounded-full px-3 py-1.5 text-xs transition-colors " +
                  (tab === item.key
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/60")
                }
              >
                {t(item.labelKey)}
                {typeof item.count === "number" ? ` · ${item.count}` : ""}
              </button>
            ))}
          </div>

          {/* 错题补练:错题 tab 顶部一键开一轮错题练习 */}
          {tab === "mistakes" && mistakeQuestions.length > 0 && !session && (
            <div className="mt-4 flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3">
              <p className="text-sm text-muted-foreground">{t("practice.mistakes_hint")}</p>
              <button
                type="button"
                onClick={() => setSession(mistakeQuestions)}
                className={"h-9 shrink-0 px-4 " + pageActionClass("primary")}
              >
                <RotateCcw size={14} />
                {t("practice.mistakes_practice")}
              </button>
            </div>
          )}

          {visible === null ? (
            <p role="status" className="py-8 text-sm text-muted-foreground">
              {t("practice.loading")}
            </p>
          ) : visible.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-border px-6 py-12 text-center">
              <h3 className="text-sm font-semibold">{t("practice.empty_title")}</h3>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-muted-foreground">
                {t("practice.empty_hint")}
              </p>
            </div>
          ) : (
            <ul className="mt-4 grid grid-cols-1 gap-2">
              {visible.map((q) => (
                <li
                  key={q.id}
                  className="group flex min-w-0 items-start gap-3 rounded-xl bg-muted/45 p-4 text-sm"
                >
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    {q.options ? t("practice.kind_choice") : t("practice.kind_written")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 leading-relaxed">{q.question}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      {isDue(q) ? (
                        <span>{t("practice.due_chip")}</span>
                      ) : (
                        q.next_due && (
                          <span>
                            {t("practice.next_due", {
                              date: parseDateTime(q.next_due).toLocaleDateString(),
                            })}
                          </span>
                        )
                      )}
                      {mistakeIds.has(q.id) && (
                        <span className="rounded-full bg-destructive/10 px-1.5 text-destructive">
                          {t("practice.mistake_chip")}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={t("practice.delete_question")}
                    title={t("practice.delete_question")}
                    onClick={async () => {
                      if (!window.confirm(t("practice.delete_confirm"))) return;
                      try {
                        await deleteQuestion(workspaceId, q.id);
                        setQuestions((prev) => (prev ?? []).filter((row) => row.id !== q.id));
                        void refresh();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="shrink-0 rounded-md p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-muted hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-5 text-[11px] text-muted-foreground">{t("practice.hint")}</p>
        </>
      )}

      {generating && (
        <GenerateDialog
          workspaceId={workspaceId}
          onClose={() => setGenerating(false)}
          onGenerated={onGenerated}
        />
      )}
    </FeaturePage>
  );
}
