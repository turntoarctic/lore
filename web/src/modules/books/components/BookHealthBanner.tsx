import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCcw, X, ScrollText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { bookApi } from "@/utils/book-api";
import type { GenerationSummary } from "@/utils/book-types";
import Tooltip from "@/core/ui/Tooltip";

export interface BookHealthBannerProps {
  bookId: string | null;
  refreshKey?: number;
  expectedRevision?: number;
  onRevisionChange?: (revision: number) => void;
  onRecompile?: (pageId: string) => void;
  /** 规划本书时检索失败——它是仅凭提案写成的，背后没有任何选定的来源。 */
  explorationFailed?: boolean;
}

interface KbDrift {
  has_drift: boolean;
  new_kbs?: string[];
  removed_kbs?: string[];
  changed_kbs?: string[];
  stale_page_ids?: string[];
}

/** 分类器标识 → 告诉读者的内容。见 `_generation_error_category`。 */
const FAILURE_CAUSES: Record<string, string> = {
  quota: "Your model credit or quota ran out.",
  authentication: "The model credentials were rejected.",
  rate_limit: "The model provider was rate-limiting the requests.",
  missing_dependency:
    "Some block types need an optional package that is not installed. Leave those types out of the book, or install the extra.",
  provider: "The model provider was unreachable or timed out.",
  content: "The model returned something the block could not read.",
};

interface LogHealth {
  total_entries: number;
  error_entries: number;
  block_failures: number;
  repeated_failures?: { signature: string; count: number }[];
}

export default function BookHealthBanner({
  bookId,
  refreshKey,
  expectedRevision,
  onRevisionChange,
  onRecompile,
  explorationFailed = false,
}: BookHealthBannerProps) {
  const { t } = useTranslation();
  const [kbDrift, setKbDrift] = useState<KbDrift | null>(null);
  const [logHealth, setLogHealth] = useState<LogHealth | null>(null);
  const [generation, setGeneration] = useState<GenerationSummary | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acknowledgeError, setAcknowledgeError] = useState<string | null>(null);
  const [canForce, setCanForce] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!bookId) {
      setKbDrift(null);
      setLogHealth(null);
      setGeneration(null);
      return;
    }
    // `refreshKey` 是图书的 `updated_at`，图书加载完成前为 undefined。
    // 等待它可避免每次打开时重复检查——而且这个检查很昂贵：
    // 它要 stat 图书知识库中的每个原始文件。
    if (refreshKey === undefined) return;
    setDismissed(false);
    (async () => {
      try {
        const data = await bookApi.health(bookId);
        if (cancelled) return;
        setKbDrift(data.kb_drift);
        setLogHealth(data.log_health);
        setGeneration(data.generation);
      } catch {
        // 忽略——健康检查不是关键功能
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId, refreshKey]);

  if (!bookId || dismissed) return null;

  const hasDrift = !!kbDrift?.has_drift;
  // 过滤掉已在别处呈现的重复失败
  // （kb_health 漂移日志已通过上方的知识库漂移区块展示）。
  const repeated = (logHealth?.repeated_failures || [])
    .filter((r) => {
      const sig = (r.signature || "").toLowerCase();
      if (sig.includes("kb_health")) return false;
      if (sig.includes("kb drift")) return false;
      return true;
    })
    .slice(0, 3);
  const blockFailures = logHealth?.block_failures || 0;
  const hasLogIssues = blockFailures >= 3 || repeated.length > 0;
  const sourceQuality = generation?.source_quality;
  const hasSourceIssues =
    !!sourceQuality &&
    (sourceQuality.status !== "ready" || sourceQuality.warnings.length > 0);
  /**
   * 实际出错的内容，与尚未发生的事情相对。
   *
   * 刻意不用 `retryable_pages`：它同样把仍*欠*工作的章节计入，
   * 于是每本书一开始生成就会升起一个警告三角——在零失败的运行上
   * 显示"3 个章节可以重试"。队列是活动面板的事务；这个横幅只为损坏服务。
   * `failed_pages` 和 `failed_blocks` 只统计真实的错误，
   * 回退到块计数是为了在后端早于该拆分时保持诚实，
   * 而不是把队列重新贴上失败的标签。
   */
  const failedPages = generation?.failed_pages ?? 0;
  const failedBlocksFromPages = generation?.failed_blocks || 0;
  const hasGenerationIssues =
    failedPages > 0 ||
    failedBlocksFromPages > 0 ||
    Object.keys(generation?.failure_categories || {}).length > 0;

  /**
   * 生成失败的原因，用语言说出来。
   *
   * `unknown` 被丢弃而不是翻译："unknown: 4"没有告诉读者任何可行动的信息，
   * 且每块的错误已经在章节本身显示。分类器*确实*识别出的类别值得一句话，
   * 因为每个类别有不同的答案——充值、等待、安装附加包，
   * 或把该块类型从书中去掉。
   */
  const failureCauses = Object.entries(generation?.failure_categories || {})
    .filter(([category]) => category !== "unknown")
    .map(([category]) => FAILURE_CAUSES[category])
    .filter((key): key is string => Boolean(key))
    .map((key) => t(key));

  if (
    !hasDrift &&
    !hasLogIssues &&
    !explorationFailed &&
    !hasSourceIssues &&
    !hasGenerationIssues
  )
    return null;

  // 把技术性签名转换为简短的人类可读标签。
  const humanizeSignature = (sig: string): string => {
    if (!sig) return t("unknown failure");
    const stripped = sig.replace(/^[a-z_]+:/i, "").trim();
    return stripped.length > 80 ? `${stripped.slice(0, 80)}…` : stripped;
  };

  const acknowledge = async (force = false) => {
    if (!bookId) return;
    setBusy(true);
    setAcknowledgeError(null);
    try {
      const result = await bookApi.refreshFingerprints(
        bookId,
        force,
        expectedRevision,
      );
      onRevisionChange?.(result.book_revision);
      setKbDrift({ has_drift: false });
      setCanForce(false);
    } catch (err) {
      setAcknowledgeError(err instanceof Error ? err.message : String(err));
      // 该拒绝针对的是仍有欠账的页面，而不是传输故障。
      // 过期检测刻意过度标记，因此提供覆盖选项，
      // 而不是留下一个谁也清不掉的横幅。
      if (!force) setCanForce(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-6 mt-4 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="flex-1 space-y-1.5">
          {explorationFailed && (
            <div>
              <strong>
                {t("This book was written without reading your sources.")}
              </strong>{" "}
              <span>
                {t(
                  "Retrieval failed while planning it, so the chapters come from the proposal alone. Rebuilding will try your knowledge bases again.",
                )}
              </span>
            </div>
          )}
          {hasSourceIssues && (
            <div>
              <strong>
                {t("Some selected sources were not fully covered.")}
              </strong>{" "}
              <span className="opacity-90">
                {sourceQuality?.missing_kbs.length
                  ? t("Missing: {{sources}}.", {
                      sources: sourceQuality.missing_kbs.join(", "),
                    })
                  : null}{" "}
                {sourceQuality?.warnings.join(" ")}
              </span>
            </div>
          )}
          {hasGenerationIssues && (
            <div className="text-xs">
              <strong>
                {failedPages > 0
                  ? t("{{count}} chapters failed to generate.", {
                      count: failedPages,
                    })
                  : t("{{count}} blocks failed to generate.", {
                      count: failedBlocksFromPages,
                    })}
              </strong>{" "}
              {/* 用读者的语言说明原因。这里过去打印分类器自己的标识和计数——
                  在计数 2 旁边写着"unknown: 4"——既没有说出读者可以行动的
                  任何东西，也与旁边的数字相矛盾。 */}
              <span className="opacity-90">{failureCauses.join(" · ")}</span>
            </div>
          )}
          {hasDrift && onRecompile && (
            <div>
              <strong>
                {t(
                  "Your knowledge bases changed since this book was generated.",
                )}
              </strong>{" "}
              <span className="opacity-90">
                {kbDrift?.new_kbs?.length ? (
                  <>
                    {t("Newly added")}:{" "}
                    <code className="rounded bg-white/40 px-1 text-[11px] dark:bg-white/10">
                      {kbDrift.new_kbs.join(", ")}
                    </code>
                    .{" "}
                  </>
                ) : null}
                {kbDrift?.changed_kbs?.length ? (
                  <>
                    {t("Updated")}:{" "}
                    <code className="rounded bg-white/40 px-1 text-[11px] dark:bg-white/10">
                      {kbDrift.changed_kbs.join(", ")}
                    </code>
                    .{" "}
                  </>
                ) : null}
                {kbDrift?.removed_kbs?.length ? (
                  <>
                    {t("Removed")}:{" "}
                    <code className="rounded bg-white/40 px-1 text-[11px] dark:bg-white/10">
                      {kbDrift.removed_kbs.join(", ")}
                    </code>
                    .{" "}
                  </>
                ) : null}
              </span>
              {kbDrift?.stale_page_ids?.length ? (
                <div className="mt-1.5 text-xs opacity-90">
                  {kbDrift.stale_page_ids.length === 1
                    ? t(
                        "{{count}} previously-compiled page may be out of date.",
                        {
                          count: kbDrift.stale_page_ids.length,
                        },
                      )
                    : t(
                        "{{count}} previously-compiled pages may be out of date.",
                        {
                          count: kbDrift.stale_page_ids.length,
                        },
                      )}{" "}
                  {onRecompile && kbDrift.stale_page_ids[0] && (
                    <button
                      onClick={() => onRecompile(kbDrift.stale_page_ids![0])}
                      className="ml-1 inline-flex items-center gap-1 rounded border border-current px-1.5 py-0.5 text-xs hover:bg-white/40"
                    >
                      <RefreshCcw className="h-3 w-3" />{" "}
                      {t("Recompile first stale page")}
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          )}
          {hasLogIssues && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <ScrollText className="h-3.5 w-3.5" />
              {blockFailures > 0 && (
                <span>
                  {blockFailures === 1
                    ? t("{{count}} block generation failure recorded.", {
                        count: blockFailures,
                      })
                    : t("{{count}} block generation failures recorded.", {
                        count: blockFailures,
                      })}
                </span>
              )}
              {repeated.length > 0 && (
                <span>
                  {repeated.length === 1
                    ? t("Recurring issue")
                    : t("Recurring issues")}
                  :{" "}
                  {repeated
                    .map(
                      (r) => `${humanizeSignature(r.signature)} (×${r.count})`,
                    )
                    .join("; ")}
                  .
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          {hasDrift && (
            <Tooltip
              label={t(
                "Available only after every stale page has been recompiled.",
              )}
            >
              <button
                onClick={() => acknowledge()}
                disabled={busy}
                className="whitespace-nowrap rounded-md border border-current px-2 py-1 text-xs font-medium hover:bg-white/40 disabled:opacity-60"
              >
                {busy ? "…" : t("Mark as seen")}
              </button>
            </Tooltip>
          )}
          {hasDrift && canForce && onRecompile && (
            <Tooltip
              label={t("Dismiss the warning without recompiling those pages.")}
            >
              <button
                onClick={() => acknowledge(true)}
                disabled={busy}
                className="whitespace-nowrap rounded-md border border-current px-2 py-1 text-xs font-medium hover:bg-white/40 disabled:opacity-60"
              >
                {t("Mark as seen anyway")}
              </button>
            </Tooltip>
          )}
          <button
            onClick={() => setDismissed(true)}
            className="rounded p-1 text-amber-700 hover:bg-white/40 dark:text-amber-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {acknowledgeError && (
          <div className="text-xs font-medium text-red-700 dark:text-red-200">
            {acknowledgeError}
          </div>
        )}
      </div>
    </div>
  );
}
