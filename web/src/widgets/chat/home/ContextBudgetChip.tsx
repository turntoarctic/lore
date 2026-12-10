import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export type ContextBudgetSegment = { key: string; tokens: number };

export type ContextBudget = {
  window: number;
  window_estimated?: boolean;
  used_tokens: number;
  free_tokens: number;
  model?: string;
  /** 实测请求实际使用的推理力度（若设置过）。 */
  reasoning_effort?: string;
  counter?: string;
  deferred_tool_count?: number;
  segments: ContextBudgetSegment[];
};

/**
 * 只用中间调色。色块与堆叠条位于 --popover 之上，
 * 它在近白与近黑之间切换，因此过浅或过深的颜色
 * 总会在其中一种主题里消失。刻意不用红色：
 * 某段占用大是信息，不是错误。
 */
const SEGMENT_COLORS: Record<string, string> = {
  messages: "#6366f1",
  system_prompt: "#0ea5e9",
  system_tools: "#14b8a6",
  mcp_tools: "#10b981",
  tool_manifest: "#84cc16",
  extended_tools: "#f59e0b",
  persona_style: "#f97316",
  partner_turn_policy: "#d946ef",
  memory: "#a855f7",
  learning_journal: "#3b82f6",
  knowledge_base_note: "#8b5cf6",
  skills: "#06b6d4",
  sources: "#0891b2",
  notebooks: "#e879a3",
  workspace: "#65a30d",
  workspace_instructions: "#0d9488",
  capability: "#64748b",
};

const FALLBACK_COLORS = [
  "#6366f1",
  "#0ea5e9",
  "#14b8a6",
  "#f59e0b",
  "#a855f7",
  "#64748b",
];

function segmentColor(key: string): string {
  const known = SEGMENT_COLORS[key];
  if (known) return known;
  // 无法识别的键意味着后端新增了本构建不认识的分段；
  // 将其哈希为稳定颜色，而不是丢弃该行。
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

/**
 * 与 components/settings/ServiceConfigEditor.tsx 中的 formatCompactTokens
 * 对应，但保留一位小数和小写 "k"，让头部读起来像一份预算
 * （"895.3k / 1M"）而不是规格表。复制而非共享，
 * 因为那边的辅助函数是模块私有的。
 */
function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const compact = (scaled: number) => scaled.toFixed(1).replace(/\.0$/, "");
  if (value >= 1_000_000) return `${compact(value / 1_000_000)}M`;
  if (value >= 1_000) return `${compact(value / 1_000)}k`;
  return String(Math.round(value));
}

function formatPercent(share: number): string {
  if (!Number.isFinite(share) || share <= 0) return "0%";
  if (share < 1) return "<1%";
  if (share < 10) return `${share.toFixed(1).replace(/\.0$/, "")}%`;
  return `${Math.round(share)}%`;
}

/**
 * 小型环形仪表；继承标签自身的颜色，色调变化随之同步。
 * 尺寸取 16，与相邻输入框选择器以 `size={16}` 渲染的
 * lucide 图标保持齐平。
 */
function UsageRing({ share }: { share: number }) {
  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.min(100, Math.max(0, share)) / 100;
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="-rotate-90 shrink-0"
    >
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="opacity-25"
      />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - filled)}
      />
    </svg>
  );
}

function SegmentRow({
  color,
  label,
  tokens,
  share,
  bordered = false,
}: {
  color: string;
  label: string;
  tokens: number;
  share: number;
  bordered?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`h-2 w-2 shrink-0 rounded-[2px] ${
          bordered ? "border border-[var(--border)]" : ""
        }`}
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--foreground)]">
        {label}
      </span>
      <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--muted-foreground)]">
        {formatTokens(tokens)}
      </span>
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-[var(--muted-foreground)]/70">
        {formatPercent(share)}
      </span>
    </div>
  );
}

/**
 * 刚结束轮次的上下文窗口占用明细（输入框工具栏）。
 *
 * 纯展示：数字由服务端从实际发送的请求测得，
 * 本组件只格式化拿到的内容。这里的每个数字都是估算值——
 * 脚注明确说明这一点，而不让看起来可信的条形图
 * 暗示我们并不具备的精度。
 */
export default function ContextBudgetChip({
  budget,
}: {
  budget: ContextBudget;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // 调用方的守卫是 `typeof === "number"`，NaN 也能通过，
  // 因此在此处钳制，避免 NaN 进入除数打印出 "NaN%"。
  const used = Number.isFinite(budget.used_tokens)
    ? Math.max(0, budget.used_tokens)
    : 0;
  // 窗口为零/缺失会让每个占比都是 NaN；回退到实测值，
  // 让弹层仍然说明真实情况。
  const total =
    Number.isFinite(budget.window) && budget.window > 0
      ? budget.window
      : Math.max(used, 1);
  const free = Number.isFinite(budget.free_tokens)
    ? Math.max(0, budget.free_tokens)
    : Math.max(0, total - used);
  const usedShare = (used / total) * 100;
  const usedPercentLabel = `${Math.round(usedShare)}%`;
  // 后端已按降序排序并丢弃空项；做防御性过滤并保持其顺序。
  // 颜色哈希与标签查找都需要 key，
  // 因此没有可用 key 的行直接丢弃而不是硬着头皮渲染。
  const segments = (budget.segments ?? []).filter(
    (segment) =>
      segment &&
      typeof segment.key === "string" &&
      segment.key.length > 0 &&
      Number.isFinite(segment.tokens) &&
      segment.tokens > 0,
  );

  const estimatedWindow = budget.window_estimated === true;
  const heuristicCounter = budget.counter === "heuristic";
  const deferredCount = budget.deferred_tool_count ?? 0;
  const hasNotes = estimatedWindow || heuristicCounter || deferredCount > 0;
  const nearFull = usedShare >= 90;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={t("contextBudget.chipAria", { percent: usedPercentLabel })}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[14px] font-medium tabular-nums transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
          open
            ? "bg-[var(--muted)] text-[var(--foreground)]"
            : nearFull
              ? "text-amber-500 hover:bg-amber-500/10"
              : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/55 hover:text-[var(--foreground)]"
        }`}
      >
        <UsageRing share={usedShare} />
        <span>{usedPercentLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("contextBudget.title")}
          style={{ transformOrigin: "bottom right" }}
          className="dt-popup-up absolute bottom-full right-0 z-50 mb-1.5 w-[min(300px,calc(100vw-32px))] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover)] shadow-lg backdrop-blur-md"
        >
          <div className="px-3 pb-2.5 pt-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                {t("contextBudget.title")}
              </span>
              {budget.model ? (
                <span className="min-w-0 truncate text-[10.5px] text-[var(--muted-foreground)]/70">
                  {budget.model}
                  {budget.reasoning_effort ? (
                    <span className="text-[var(--muted-foreground)]/50">
                      {" · "}
                      {t("Reasoning effort")}: {budget.reasoning_effort}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-[12.5px] font-semibold tabular-nums text-[var(--foreground)]">
                {t("contextBudget.usage", {
                  used: formatTokens(used),
                  total: formatTokens(total),
                  percent: usedPercentLabel,
                })}
              </span>
              {estimatedWindow ? (
                <span className="shrink-0 rounded-full bg-[var(--muted)] px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  {t("contextBudget.estimated")}
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--muted)]">
              {segments.map((segment) => (
                <div
                  key={segment.key}
                  style={{
                    width: `${Math.min(100, (segment.tokens / total) * 100)}%`,
                    backgroundColor: segmentColor(segment.key),
                  }}
                />
              ))}
            </div>
          </div>

          <div className="max-h-[240px] space-y-1.5 overflow-y-auto px-3 pb-2.5">
            {segments.map((segment) => (
              <SegmentRow
                key={segment.key}
                color={segmentColor(segment.key)}
                label={t(`contextBudget.segment.${segment.key}`, {
                  defaultValue: segment.key.replace(/_/g, " "),
                })}
                tokens={segment.tokens}
                share={(segment.tokens / total) * 100}
              />
            ))}
            <SegmentRow
              bordered
              color="var(--muted)"
              label={t("contextBudget.freeSpace")}
              tokens={free}
              share={(free / total) * 100}
            />
          </div>

          {hasNotes && (
            <div className="space-y-1 border-t border-[var(--border)]/60 px-3 py-2 text-[10.5px] leading-[1.5] text-[var(--muted-foreground)]/80">
              {estimatedWindow && (
                <p>{t("contextBudget.note.estimatedWindow")}</p>
              )}
              {heuristicCounter && (
                <p>{t("contextBudget.note.heuristicCounter")}</p>
              )}
              {deferredCount > 0 && (
                <p>
                  {t("contextBudget.note.deferredTools", {
                    count: deferredCount,
                  })}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
