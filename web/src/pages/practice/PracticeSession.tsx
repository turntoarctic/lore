/** 复习 runner(布局参照 DT PracticeSession:进度条 + 单题卡 + 四档评分;
 *  again 的题排回队尾,队空即完屏。中途退出需确认。 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import type { QuestionInfo } from "../../contracts";
import { recordAttempt } from "./api";

type Grade = "again" | "hard" | "good" | "easy";

const RATINGS: { value: Grade; labelKey: string; descKey: string }[] = [
  { value: "again", labelKey: "practice.grade_again", descKey: "practice.grade_again_desc" },
  { value: "hard", labelKey: "practice.grade_hard", descKey: "practice.grade_hard_desc" },
  { value: "good", labelKey: "practice.grade_good", descKey: "practice.grade_good_desc" },
  { value: "easy", labelKey: "practice.grade_easy", descKey: "practice.grade_easy_desc" },
];

export default function PracticeSession({
  workspaceId,
  questions,
  onClose,
}: {
  workspaceId: string;
  questions: QuestionInfo[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState<QuestionInfo[]>(questions);
  const [total] = useState(questions.length);
  const [index, setIndex] = useState(0);
  const [saved, setSaved] = useState(0);
  const [repeated, setRepeated] = useState(0);
  const [exitAsk, setExitAsk] = useState(false);

  const complete = index >= queue.length;

  /** 中途退出(已有进度)先确认;完屏/零进度直接退 */
  const requestClose = () => {
    if (complete || saved + repeated === 0) onClose();
    else setExitAsk(true);
  };

  const onRated = (question: QuestionInfo, grade: Grade | "skip") => {
    if (grade === "skip") {
      // 跳过:不记作答不计入 saved,直接过
      setIndex((value) => value + 1);
      return;
    }
    if (grade === "again") {
      setQueue((current) => [...current, question]);
      setRepeated((value) => value + 1);
    } else {
      setSaved((value) => value + 1);
    }
    setIndex((value) => value + 1);
  };

  return (
    <section className="mx-auto max-w-3xl">
      <div className="mb-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={requestClose}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft size={15} />
          {t("practice.back")}
        </button>
        {!complete && (
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {t("practice.remaining", { count: total - saved })}
          </p>
        )}
      </div>
      <progress
        max={total || 1}
        value={saved}
        aria-label={t("practice.progress")}
        className="mb-6 h-1.5 w-full accent-primary"
      />
      {exitAsk && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={t("practice.exit_confirm_title")}
          className="mb-4 rounded-xl border border-border bg-card p-4"
        >
          <p className="text-sm">{t("practice.exit_confirm")}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExitAsk(false)}
              className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
            >
              {t("practice.exit_no")}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-destructive px-3 py-1.5 text-xs text-primary-foreground hover:opacity-90"
            >
              {t("practice.exit_yes")}
            </button>
          </div>
        </div>
      )}
      {complete ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-12 text-center">
          <CheckCircle2 className="mx-auto mb-4 text-emerald-600" size={32} />
          <h2 className="text-2xl font-semibold">{t("practice.complete")}</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("practice.complete_saved", { count: saved })}
          </p>
          {repeated > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("practice.complete_repeated", { count: repeated })}
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className="mt-6 rounded-xl bg-primary px-5 py-2.5 text-sm text-primary-foreground hover:opacity-90"
          >
            {t("practice.back")}
          </button>
        </div>
      ) : (
        <QuestionTurn
          key={`${index}:${queue[index].id}`}
          workspaceId={workspaceId}
          question={queue[index]}
          onRated={(grade) => onRated(queue[index], grade)}
        />      )}
    </section>
  );
}

/** 单题一轮:key 随 index 变化,选中/揭示状态随之重置;
 *  grade = "skip" 表示跳过(不记作答,直接下一题) */
function QuestionTurn({
  workspaceId,
  question,
  onRated,
}: {
  workspaceId: string;
  question: QuestionInfo;
  onRated: (grade: Grade | "skip") => void;
}) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<number | null>(null);
  const [written, setWritten] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hasOptions = Boolean(question.options && question.options.length > 0);

  const rate = async (grade: Grade) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await recordAttempt(workspaceId, question.id, grade);
      onRated(grade);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-8">
      {error && (
        <div role="alert" className="mb-4 rounded-lg bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      )}
      <p className="text-base leading-relaxed">{question.question}</p>
      {hasOptions ? (
        <fieldset disabled={revealed || busy} className="mt-6 grid gap-2">
          <legend className="sr-only">{t("practice.your_answer")}</legend>
          {question.options!.map((option, i) => (
            <label
              key={i}
              className={
                "flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm " +
                (choice === i
                  ? "border-primary bg-primary/5"
                  : "border-border hover:bg-muted/40")
              }
            >
              <input
                type="radio"
                name={"practice-" + question.id}
                checked={choice === i}
                onChange={() => setChoice(i)}
                className="mt-1 accent-primary"
              />
              <span className="min-w-0">{option}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="mt-6 block text-sm font-medium">
          {t("practice.your_answer")}
          <textarea
            value={written}
            onChange={(e) => setWritten(e.target.value)}
            disabled={revealed || busy}
            rows={5}
            placeholder={t("practice.written_placeholder")}
            className="mt-2 block w-full resize-y rounded-xl border border-border bg-background p-3 font-normal outline-none focus:border-primary"
          />
        </label>
      )}
      {!revealed ? (
        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setRevealed(true)}
            className="rounded-xl bg-primary px-4 py-2.5 text-sm text-primary-foreground disabled:opacity-50"
          >
            {t("practice.reveal")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRated("skip")}
            className="rounded-xl border border-border px-3.5 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground disabled:opacity-50"
          >
            {t("practice.skip")}
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          <div className="rounded-xl bg-muted/50 p-4">
            <p className="mb-2 text-sm font-semibold">{t("practice.answer_label")}</p>
            <div className="text-sm leading-relaxed">{question.answer}</div>
            {question.explanation && (
              <div className="mt-3 border-t border-border pt-3">
                <p className="mb-2 text-sm font-semibold">{t("practice.explanation_label")}</p>
                <div className="text-sm leading-relaxed text-muted-foreground">
                  {question.explanation}
                </div>
              </div>
            )}
          </div>
          <div>
            <h3 className="text-sm font-medium">{t("practice.how_well")}</h3>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {RATINGS.map((rating) => (
                <button
                  key={rating.value}
                  type="button"
                  disabled={busy}
                  onClick={() => void rate(rating.value)}
                  className="rounded-xl border border-border p-3 text-left transition hover:border-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <span className="block text-sm font-semibold">{t(rating.labelKey)}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t(rating.descKey)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
