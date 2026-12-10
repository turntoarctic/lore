/**
 * 掌握度问题的作答卡片。
 *
 * 它的同类 `AskUserOptions` 的存在是为了解决一个决策阻塞：它显示一个标签，
 * 以及模型关于该选择还想说的其他内容。掌握度问题不适合那种形式——
 * 它的选项*就是*文本主体，且带有编号——因此通用卡片会把字母打印两遍，
 * 一次作为徽标、一次作为标签，出现在它所标注的答案上方。
 *
 * 外观遵循掌握度界面早已为自己定下的规则（见 `mastery-theme.css`）：
 * 状态由*形态*承载，而不是由皮肤承载。因此没有带框面板、
 * 没有填充行、没有彩色判定横幅——一个问题就是左边距上的一条竖线、
 * 一个提示词，和几行可供挑选的文字。变化的是那条竖线：
 * 轮到学习者作答时是中性色，闸门给出裁决后是主色或危险色。
 * 它应读作纸面上的一道题，而不是一张要填写的表单。
 */

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { LearningText } from "@/widgets/common/LearningText";
import InlineMarkdown from "@/widgets/common/InlineMarkdown";
import { useCardSubmission } from "@/hooks/use-card-submission";
import { REPLY_NOT_DELIVERED } from "@/utils/ask-user-state";
import {
  MASTERY_ANSWER_REJECTED_MESSAGE,
  type MasteryGradeResult,
  type MasteryQuestion,
} from "@/utils/mastery-question";

/** 难度是三级量表；其他值不显示。 */
const DIFFICULTY_LABELS: Record<string, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

type OptionState = "idle" | "picked" | "correct" | "wrong";

function OptionRow({
  option,
  index,
  state,
  disabled,
  onPick,
}: {
  option: { label: string; body: string };
  index: number;
  state: OptionState;
  disabled: boolean;
  onPick: () => void;
}) {
  const letter = option.label || String.fromCharCode(65 + index);
  // 标记自行承载状态：描边 → 填充，颜色由判定结果赋予。
  // 行本身永远不会变成彩色色块。
  const marker =
    state === "correct" || state === "picked"
      ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
      : state === "wrong"
        ? "border-[var(--destructive)] bg-[var(--destructive)] text-[var(--destructive-foreground)]"
        : "border-[var(--border)] text-[var(--muted-foreground)] group-hover:border-[color-mix(in_srgb,var(--foreground)_35%,transparent)] group-hover:text-[var(--foreground)]";
  const body =
    state === "wrong"
      ? "text-[var(--muted-foreground)]"
      : "text-[var(--foreground)]";
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className={
        "group -mx-2 flex items-baseline gap-3 rounded-lg px-2 py-1.5 text-left transition-colors " +
        (disabled
          ? "cursor-default"
          : "hover:bg-[color-mix(in_srgb,var(--foreground)_3.5%,transparent)]")
      }
    >
      <span
        className={
          "relative top-px flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border text-[10.5px] font-semibold transition-colors " +
          marker
        }
      >
        {letter}
      </span>
      {/* 正文就是选项本身。绝不会印在自己字母的旁边。 */}
      <span className={"min-w-0 flex-1 text-[13.5px] leading-relaxed " + body}>
        <LearningText size={13.5}><InlineMarkdown content={option.body} /></LearningText>
      </span>
    </button>
  );
}

interface MasteryQuestionCardProps {
  question: MasteryQuestion;
  /** 闸门的裁决（一旦作出）。 */
  grade: MasteryGradeResult | null;
  /** 学习者已回答过这张卡片（本轮或更早）。 */
  answered: boolean;
  /** 学习者放弃了该问题；引擎未评分即关闭。 */
  skipped?: boolean;
  /** 他们回答的内容（转录中有记录时）。 */
  submittedAnswer: string;
  /** 唯一的服务端拒绝事件；变化会重新打开乐观发送的卡片。 */
  rejectionKey?: string;
  onSubmit: (payload: {
    text?: string;
    answers?: Array<{ questionId: string; text: string }>;
  }) => void | boolean | Promise<void | boolean>;
  /** 放弃该问题，让导师继续。无法自行发起一轮的界面不提供此属性，
   *  该控件随之完全隐藏。 */
  onSkip?: (questionId: string) => void | boolean | Promise<void | boolean>;
  onChallenge?: (questionId: string) => void | boolean | Promise<void | boolean>;
}

/** 同样的原生控件，但提交由其所属的组统一负责。 */
interface GroupInput {
  locked: boolean;
  onChange: (questionId: string, answer: string, sourceAvailable: boolean) => void;
}

const SingleMasteryQuestionCard = memo(function SingleMasteryQuestionCard({
  question, grade, answered, skipped, submittedAnswer, onSubmit, onSkip,
  onChallenge, groupInput, rejectionKey,
}: MasteryQuestionCardProps & { groupInput?: GroupInput }) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<string>(() => grade?.final === false ? grade.learnerAnswer : "");
  const [skipping, setSkipping] = useState(false);
  const [sourceUnavailable, setSourceUnavailable] = useState(false);
  const [freeText, setFreeText] = useState(() => grade?.final === false ? grade.learnerAnswer : "");
  const [freeSelected, setFreeSelected] = useState(false);
  const acknowledgementKey = grade ? grade.receiptKey ?? JSON.stringify(grade) : undefined;
  const { sending, failed: sendFailed, submit } = useCardSubmission(onSubmit, rejectionKey, acknowledgementKey);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (freeSelected) textareaRef.current?.focus();
  }, [freeSelected]);

  const hasChoices = question.options.length > 0;
  const usesFreeText = freeSelected || !hasChoices;
  const answer = usesFreeText ? freeText.trim() : picked;
  // 跳过与作答以完全相同的方式落定卡片：引擎已关闭该问题，
  // 卡片上再没有需要发送的内容。
  const settled = (answered && grade?.final !== false) || skipped === true;
  const ungraded = grade?.result === "ungraded";
  const locked = settled || sending || skipping || groupInput?.locked === true;

  const onGroupChange = groupInput?.onChange;
  useEffect(() => {
    onGroupChange?.(question.questionId, answer, !sourceUnavailable);
  }, [onGroupChange, question.questionId, answer, sourceUnavailable]);

  const handleSkip = useCallback(() => {
    if (locked || !onSkip) return;
    setSkipping(true);
    void Promise.resolve(onSkip(question.questionId)).then((accepted) => {
      // 与作答相同的规则：只有显式拒绝才重新打开卡片。
      if (accepted === false) setSkipping(false);
    });
  }, [locked, onSkip, question.questionId]);

  const handleSubmit = useCallback(() => {
    if (locked || !answer || sourceUnavailable) return;
    void submit({
      text: answer,
      answers: [{ questionId: question.questionId, text: answer }],
    });
  }, [answer, locked, sourceUnavailable, submit, question.questionId]);

  // 视哪条答案为学习者的作答：优先采用已评分记录提交的内容，
  // 而不是这个浏览器恰好记住的。
  const learnerAnswer = grade?.learnerAnswer || submittedAnswer || answer;
  const difficultyLabel = DIFFICULTY_LABELS[question.difficulty] ?? "";
  const meta = [
    question.objectiveName,
    difficultyLabel ? t(difficultyLabel) : "",
    question.attempt > 1
      ? t("Attempt {{count}}", { count: question.attempt })
      : "",
  ].filter(Boolean);

  // 左边距上的竖线就是全部的状态指示。
  const rule = ungraded ? "border-dashed border-[var(--border)]" : grade
    ? grade.isCorrect
      ? "border-[var(--primary)]"
      : "border-[var(--destructive)]"
    : skipped
      ? // 已关闭但未作判定——虚线表示"搁置"，
        // 实线则会宣称一个从未作出的裁决。
        "border-dashed border-[var(--border)]"
      : "border-[var(--border)]";

  const optionState = (option: { label: string }): OptionState => {
    if (grade) {
      if (ungraded) return "idle";
      if (option.label && option.label === grade.correctLabel) return "correct";
      if (option.label && option.label === learnerAnswer && !grade.isCorrect)
        return "wrong";
      return "idle";
    }
    if (settled) return option.label === learnerAnswer ? "picked" : "idle";
    return !freeSelected && option.label === picked ? "picked" : "idle";
  };

  return (
    <div className={"my-4 border-l-2 pl-4 transition-colors sm:pl-5 " + rule}>
      {meta.length > 0 ? (
        <div className="text-[11px] leading-5 text-[var(--muted-foreground)]">
          {meta.join(" · ")}
        </div>
      ) : null}

      <div className="mt-0.5 font-serif text-[15.5px] font-semibold leading-relaxed tracking-[-0.01em] text-[var(--foreground)]">
        <LearningText size={15.5}><InlineMarkdown content={question.prompt} /></LearningText>
      </div>
      {question.visual && <div className="mt-3 space-y-2 text-xs text-[var(--muted-foreground)]">
        <p>{grade?.independent === false || question.visual.hintsUsed || question.visual.answerCues !== "none" ? t("Guided visual practice — this does not demonstrate independent mastery.") : t("Visual practice with the original source.")}</p>
        {sourceUnavailable && <p role="alert">{t("The source image is unavailable. Open the source or ask your tutor to inspect its current version.")}</p>}
        {question.visual.keyStatus !== "verified" && <p>{t("The reference key is uncertain. This practice will remain ungraded.")}</p>}
        {question.visual.pixelsInspected === false && <p>{t("Current model input has no verified source pixels. Retrieve the image again with a vision-capable model before grading.")}</p>}
        {question.visual.sources.map((source, index) => <figure key={`${source.imageUrl}-${index}`}>
          {/* 需要鉴权的来源端点依赖浏览器自身的 cookie。 */}
          <a href={source.imageUrl} target="_blank" rel="noreferrer"><img src={source.imageUrl} alt={t("Original source evidence")} onError={() => setSourceUnavailable(true)} className="max-h-80 max-w-full object-contain" /></a>
          <figcaption><a className="underline" href={source.url} target="_blank" rel="noreferrer">{source.sourcePath}{source.page ? ` · ${t("Page")} ${source.page}` : ""}</a></figcaption>
        </figure>)}
      </div>}

      {hasChoices ? (
        <div className="mt-2.5 flex flex-col gap-0.5">
          {question.options.map((option, idx) => (
            <OptionRow
              key={`${option.label}-${idx}`}
              option={option}
              index={idx}
              state={optionState(option)}
              disabled={locked}
              onPick={() => {
                setFreeSelected(false);
                setPicked(option.label);
              }}
            />
          ))}
        </div>
      ) : null}

      {question.allowFreeText && !settled ? (
        <div className="mt-1.5">
          {freeSelected || !hasChoices ? (
            <textarea
              ref={textareaRef}
              aria-label={question.prompt}
              value={freeText}
              onChange={(event) => setFreeText(event.target.value)}
              placeholder={t("Write your answer…")}
              rows={hasChoices ? 2 : 3}
              disabled={locked}
              className="w-full resize-y rounded-lg border border-[var(--border)] bg-transparent px-2.5 py-2 text-[13.5px] leading-relaxed text-[var(--foreground)] outline-none transition-colors placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_75%,transparent)] focus:border-[color-mix(in_srgb,var(--foreground)_35%,transparent)] disabled:opacity-60"
            />
          ) : (
            <button
              type="button"
              onClick={() => setFreeSelected(true)}
              disabled={locked}
              className="-mx-2 flex items-baseline gap-3 rounded-lg px-2 py-1.5 text-left text-[13px] text-[var(--muted-foreground)] transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_3.5%,transparent)] hover:text-[var(--foreground)] disabled:cursor-default"
            >
              <span className="relative top-px flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--border)] text-[10.5px] font-semibold">
                +
              </span>
              {t("Answer in my own words")}
            </button>
          )}
        </div>
      ) : null}

      {/* 裁决，以一条细线之下的文字呈现——而不是又一块彩色面板。 */}
      {grade ? (
        <div className="mt-3 border-t border-[var(--border)] pt-2.5">
          <div className="text-[12.5px] leading-relaxed">
            <span
              className={
                "font-semibold " +
                (ungraded ? "text-[var(--muted-foreground)]" : grade.isCorrect
                  ? "text-[var(--primary)]"
                  : "text-[var(--destructive)]")
              }
            >
              {ungraded ? t("Ungraded — mastery unchanged") : grade.result === "partial" ? t("Partially correct") : grade.isCorrect ? t("Correct") : t("Not quite")}
            </span>
            {!ungraded && !grade.isCorrect && grade.correctLabel ? (
              <span className="text-[var(--foreground)]">
                {" · "}
                <LearningText inline size={12.5}>{t("Answer: {{label}}", { label: grade.correctLabel })}</LearningText>
              </span>
            ) : null}
          </div>
          {grade.explanation ? (
            <div className="mt-1 text-[12.5px] leading-relaxed text-[var(--muted-foreground)]">
              <LearningText size={12.5}><InlineMarkdown content={grade.explanation} /></LearningText>
            </div>
          ) : null}
          {grade.feedback && grade.feedback !== grade.explanation && <div className="mt-1 text-[12.5px]"><LearningText size={12.5}><InlineMarkdown content={grade.feedback} /></LearningText></div>}
          {onChallenge && <button type="button" className="mt-2 text-xs underline" onClick={() => onChallenge(question.questionId)}>{t("Review or challenge this assessment")}</button>}
        </div>
      ) : null}

      {/* 底部操作区：仅当问题仍轮到学习者作答时显示。 */}
      {!groupInput && (!settled ? (
        <div className="mt-3 flex items-center justify-between gap-3">
          <span
            className={
              "text-[11px] " +
              (sendFailed
                ? "text-[var(--destructive)]"
                : "text-[var(--muted-foreground)]")
            }
          >
            {sending
              ? t("Sending your answers…")
              : sendFailed
                ? t(rejectionKey ? MASTERY_ANSWER_REJECTED_MESSAGE : REPLY_NOT_DELIVERED)
                : hasChoices
                  ? t("Pick the option you think is right.")
                  : t("Write your answer to continue.")}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {/* 不是死胡同：引擎为每条路径保留一个待答问题，
                没有它，导师的下一个问题还是这一题。
                做得安静，因为跳过是较少见的选择。 */}
            {onSkip ? (
              <button
                type="button"
                onClick={handleSkip}
                disabled={locked}
                className="rounded-md px-2 py-1.5 text-[12px] text-[var(--muted-foreground)] transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {skipping ? t("Skipping…") : t("Skip this one")}
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={locked || !answer || sourceUnavailable}
              className="rounded-md bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("Submit")}
            </button>
          </div>
        </div>
      ) : skipped ? (
        <div className="mt-2.5 text-[11px] text-[var(--muted-foreground)]">
          {t("Skipped — no attempt was recorded for this question.")}
        </div>
      ) : !grade ? (
        <div className="mt-2.5 text-[11px] text-[var(--muted-foreground)]">
          {t("Answer submitted — your tutor is checking it.")}
        </div>
      ) : null)}
    </div>
  );
});

function GroupedMasteryQuestionCard({
  question, grade, answered, skipped, onSubmit, onSkip, onChallenge, rejectionKey,
}: MasteryQuestionCardProps) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<Record<string, { text: string; available: boolean }>>({});
  const [skipping, setSkipping] = useState(false);
  const [skipFailed, setSkipFailed] = useState(false);
  const questions = question.questions ?? [];
  const acknowledgementKey = grade ? grade.receiptKey ?? JSON.stringify(grade.results ?? []) : undefined;
  const { sending, failed, submit } = useCardSubmission(onSubmit, rejectionKey, acknowledgementKey);
  const settled = ((answered || Boolean(grade)) && grade?.complete !== false && grade?.final !== false) || skipped === true;
  const locked = settled || sending || skipping;
  const remaining = questions.filter((part) => !grade?.results?.some((result) => result.questionId === part.questionId && result.final !== false));
  const drafted = remaining.filter((part) => Boolean(answers[part.questionId]?.text));
  const ready = questions.length >= 2 && drafted.length > 0 && drafted.every((part) => answers[part.questionId]?.available);

  const updateAnswer = useCallback((questionId: string, text: string, available: boolean) => {
    setAnswers((current) => current[questionId]?.text === text && current[questionId]?.available === available
      ? current : { ...current, [questionId]: { text, available } });
  }, []);

  const handleSubmit = () => {
    if (locked || !ready) return;
    const parts = drafted.map((part) => ({ questionId: part.questionId, text: answers[part.questionId].text }));
    void submit({ text: parts.map((part) => `${questions.findIndex((question) => question.questionId === part.questionId) + 1}. ${part.text}`).join("\n"), answers: parts });
  };

  const handleSkip = async () => {
    if (locked || !onSkip) return;
    setSkipping(true);
    setSkipFailed(false);
    try {
      if (await onSkip(question.questionId) === false) {
        setSkipping(false);
        setSkipFailed(true);
      }
    } catch {
      setSkipping(false);
      setSkipFailed(true);
    }
  };

  return <section className="my-4" aria-label={question.prompt}>
    {question.prompt && <div className="font-serif font-semibold"><LearningText size={16}><InlineMarkdown content={question.prompt} /></LearningText></div>}
    {questions.map((part) => {
      const partGrade = grade?.results?.find((result) => result.questionId === part.questionId) ?? null;
      return <SingleMasteryQuestionCard key={part.questionId} question={part} grade={partGrade}
        answered={settled || (Boolean(partGrade) && partGrade?.final !== false)} skipped={skipped} submittedAnswer={partGrade?.learnerAnswer ?? ""}
        onSubmit={onSubmit} onChallenge={onChallenge} groupInput={{ locked, onChange: updateAnswer }} />;
    })}
    {!settled ? <div className="mt-3 flex items-center justify-between gap-3">
      <span className={failed || skipFailed ? "text-xs text-[var(--destructive)]" : "text-xs text-[var(--muted-foreground)]"}>
        {sending ? t("Sending your answers…") : failed || skipFailed
          ? t(failed && rejectionKey ? MASTERY_ANSWER_REJECTED_MESSAGE : REPLY_NOT_DELIVERED)
          : t("Write your answer to continue.")}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        {onSkip && <button type="button" onClick={() => void handleSkip()} disabled={locked}
          className="rounded-md px-2 py-1.5 text-xs text-[var(--muted-foreground)] disabled:opacity-40">
          {skipping ? t("Skipping…") : t("Skip this one")}
        </button>}
        <button type="button" onClick={handleSubmit} disabled={locked || !ready}
          className="rounded-md bg-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary-foreground)] disabled:opacity-40">
          {t("Submit")}
        </button>
      </div>
    </div> : skipped ? <p className="text-xs text-[var(--muted-foreground)]">{t("Skipped — no attempt was recorded for this question.")}</p>
      : !grade ? <p className="text-xs text-[var(--muted-foreground)]">{t("Answer submitted — your tutor is checking it.")}</p> : null}
  </section>;
}

export const MasteryQuestionCard = memo(function MasteryQuestionCard(props: MasteryQuestionCardProps) {
  return props.question.questionType === "group"
    ? <GroupedMasteryQuestionCard key={props.question.questionId} {...props} />
    : <SingleMasteryQuestionCard {...props} />;
});

export default MasteryQuestionCard;
