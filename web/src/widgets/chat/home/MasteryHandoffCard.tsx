import { memo, useState } from "react";
import { useRouter } from "@/router/navigation";
import { GraduationCap, RotateCcw, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ActivityMark } from "@/widgets/activity";
import { formatRelative } from "@/widgets/space/learning/format";
import {
  masteryHandoffHref,
  type MasteryHandoffPayload,
} from "@/utils/mastery-handoff";
import { setPendingPrompt } from "@/utils/pending-prompt";

/**
 * 聊天用于把学习者移交到掌握度学习会话的卡片。
 *
 * 聊天能找到学习者的主题和课程，却没有地图、大纲和闸门，
 * 因此"带我从头过一遍第一课"的答案是之门，而不是课程本身。
 * 这就是那扇门：目的地、理由与开场消息在发生任何事之前都清晰可见。
 *
 * 三个值得保留的决策：
 *
 * **开场白可编辑。** 它是助手对如何开始的提议，不是指令。
 * 想以稍有不同的问题进入的学习者，不应被迫先进入、清空输入框再重打。
 *
 * **任何东西都不自行导航。** 接受这张卡片是移动页面的唯一方式。
 *
 * **进度属于主题，不属于卡片。** 展示路径的真实位置才让移交
 * 清晰可读：一门已掌握 9/12 的课程的"复习第 1 课"，
 * 与同一句话出现在一门刚刚开始的课程上是完全不同的提议。
 *
 * 与 `deeptutor/tools/mastery_nav.py` 对应；载荷由
 * `lib/mastery-handoff.ts` 的 `extractMasteryHandoffs` 读取。
 */

/**
 * 主题的标识：有自己的 emoji 时用它，否则用路径图标。
 *
 * 圆环与柔和的内部浅染刻意沿用思考球体的视觉词汇——
 * 一个圆形、低对比的标记，读作产品自身表面的一部分，
 * 而不是丢在聊天气泡上的图标。
 */
function TopicSigil({ emoji, kind }: { emoji: string; kind: string }) {
  const Glyph = kind === "new" ? Sparkles : GraduationCap;
  return (
    <span
      aria-hidden
      className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--primary)_22%,transparent)] bg-[radial-gradient(circle_at_30%_25%,color-mix(in_srgb,var(--primary)_14%,transparent),transparent_70%)] text-[15px] leading-none"
    >
      {emoji ? (
        <span className="translate-y-[0.5px]">{emoji}</span>
      ) : (
        <Glyph size={15} strokeWidth={1.7} className="text-[var(--primary)]" />
      )}
    </span>
  );
}

/**
 * 路径完成了多少：一小段条形，画在它所表示的数字旁边。
 *
 * 掌握度是逐目标的闸门，因此诚实的数字是"12 项掌握 9 项"，
 * 绝不是平均值。条形就是这个事实的图形化，刻意做得短且紧邻数字，
 * 而不是横贯整张卡片——移交之上的全宽条读作卡片自身的
 * 进度*指示器*，仿佛有什么正在加载。
 */
function PathProgress({
  mastered,
  objectives,
}: {
  mastered: number;
  objectives: number;
}) {
  if (objectives <= 0) return null;
  const share = Math.max(0, Math.min(1, mastered / objectives));
  return (
    <span
      aria-hidden
      className="inline-block h-[3px] w-11 shrink-0 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--foreground)_12%,transparent)]"
    >
      <span
        className="block h-full rounded-full bg-[var(--primary)] transition-[width] duration-500 ease-out"
        style={{ width: `${Math.round(share * 100)}%` }}
      />
    </span>
  );
}

const MasteryHandoff = memo(function MasteryHandoff({
  data,
}: {
  data: MasteryHandoffPayload;
}) {
  const { t, i18n } = useTranslation();
  const zh = Boolean(i18n.language?.toLowerCase().startsWith("zh"));
  const router = useRouter();
  const [draft, setDraft] = useState(data.opening_message);

  const resuming = data.kind === "open";
  const headline =
    data.reason ||
    (resuming
      ? t("Pick this back up where you left it")
      : t("Start a fresh session on this path"));

  const go = () => {
    const opening = draft.trim();
    // 限定在掌握度界面且只消费一次，学习者拒绝过的提议
    // 不会在之后打开的任何界面中再次出现。
    if (opening) setPendingPrompt(opening, "mastery_path");
    router.push(masteryHandoffHref(data));
  };

  const stats = [
    data.objectives > 0
      ? `${data.mastered}/${data.objectives} ${t("mastered")}`
      : "",
    data.due_reviews > 0
      ? `${data.due_reviews} ${t("due for review")}`
      : "",
  ].filter(Boolean);

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_14px_rgba(0,0,0,0.04)]">
      <div className="flex items-start gap-3 p-4">
        <TopicSigil emoji={data.emoji} kind={data.kind} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium leading-snug text-[var(--foreground)]">
            {headline}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
            <span className="truncate">
              {data.path_name || t("Mastery Path")}
            </span>
            {data.module_name ? (
              <>
                <span aria-hidden>·</span>
                {/* 课程是"复习第一课"这类请求的全部重点，
                    因此做成标签而不是又一段灰色文字。 */}
                <span className="rounded-full bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-1.5 py-[1px] text-[10.5px] font-medium text-[color-mix(in_srgb,var(--primary)_75%,var(--foreground))]">
                  {data.module_name}
                </span>
              </>
            ) : null}
          </div>
          {stats.length ? (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
              <PathProgress
                mastered={data.mastered}
                objectives={data.objectives}
              />
              <span>{stats.join(" · ")}</span>
            </div>
          ) : null}

          {draft || data.opening_message ? (
            <label className="mt-3 block">
              <span className="text-[10.5px] text-[color-mix(in_srgb,var(--muted-foreground)_80%,transparent)]">
                {t("Opens with")}
              </span>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={2}
                className="mt-1 w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-[12px] leading-relaxed text-[var(--foreground)] outline-none transition-colors focus:border-[var(--ring)]"
              />
            </label>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={go}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--primary-foreground)] transition hover:opacity-90"
            >
              {resuming ? (
                <RotateCcw size={12} strokeWidth={2} />
              ) : (
                <Sparkles size={12} strokeWidth={2} />
              )}
              {resuming ? t("Continue this session") : t("Begin a session")}
            </button>
            {resuming ? (
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
                {/* 与侧边栏和追踪使用的同一标记，
                    "里面有一个问题在等待"在任何地方读起来都一致。 */}
                <ActivityMark
                  state={
                    data.session_running
                      ? "running"
                      : data.session_awaiting
                        ? "awaiting"
                        : "done"
                  }
                  size={11}
                />
                <span className="truncate">
                  {data.session_title || t("Untitled session")}
                </span>
                {data.session_awaiting ? (
                  <span className="shrink-0 text-[var(--warning)]">
                    {t("a question is waiting")}
                  </span>
                ) : data.session_updated_at > 0 ? (
                  <span className="shrink-0">
                    {formatRelative(data.session_updated_at, zh)}
                  </span>
                ) : null}
              </span>
            ) : (
              <span className="text-[11px] text-[var(--muted-foreground)]">
                {t("The path keeps all of its progress")}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
MasteryHandoff.displayName = "MasteryHandoff";

export const MasteryHandoffCards = memo(function MasteryHandoffCards({
  handoffs,
}: {
  handoffs: MasteryHandoffPayload[];
}) {
  if (handoffs.length === 0) return null;
  return (
    <>
      {handoffs.map((handoff) => (
        <MasteryHandoff
          key={`${handoff.kind}:${handoff.path_id}:${handoff.session_id}:${handoff.module_id}`}
          data={handoff}
        />
      ))}
    </>
  );
});
MasteryHandoffCards.displayName = "MasteryHandoffCards";
