import Tooltip from "@/core/ui/Tooltip";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { apiFetch, apiUrl } from "@/utils/api";
import { StatusStripDivider } from "@/widgets/settings/shared";

/**
 * 实时常驻内存读数 —— 自模型/搜索项移入独立页面后，这是设置状态条
 * 的核心内容。
 *
 * 由 `/api/system/memory`（deeptutor/runtime/memory_probe.py）提供，
 * 它遍历整个 Lore 进程树 —— 后端、Next.js 服务器，以及仍在运行的
 * 各种沙箱和子智能体 CLI —— 而非仅统计当前进程。使用独立端点，不
 * 属于 `/system/status`：那个快照会解析模型配置且每次挂载只获取一次，
 * 而这里是持续轮询。
 *
 * 所有信息都内联展示而非藏在悬停提示中：观察内存变化时，按进程拆分
 * 的数值才是真正想要的，把它藏起来只会让人在数值不断变化时去追一个
 * 提示框。
 *
 * 对于非管理员以及无法读取进程树的平台，端点返回 `{available: false}`，
 * 此时这里不渲染任何内容。
 */

const POLL_MS = 10_000;

/** 进程树中的一个角色；`count` 会把例如三个存活沙箱合并成一行。 */
interface MemoryProcess {
  label: string;
  count: number;
  rss_bytes: number;
}

interface MemoryUsage {
  available: boolean;
  total_rss_bytes?: number;
  limit_bytes?: number | null;
  available_bytes?: number | null;
  limit_source?: string;
  usage_ratio?: number | null;
  partial?: boolean;
  processes?: MemoryProcess[];
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** 三分之二以内为绿色，超过为琥珀色，接近可能触发 OOM killer 时为红色。 */
function pressureDotClass(ratio: number | null | undefined): string {
  if (ratio == null) return "bg-emerald-500";
  if (ratio >= 0.9) return "bg-red-400";
  if (ratio >= 0.7) return "bg-amber-400";
  return "bg-emerald-500";
}

export default function MemoryUsageItem() {
  const { t } = useTranslation();
  const [usage, setUsage] = useState<MemoryUsage | null>(null);

  const roleLabel = useCallback(
    (row: MemoryProcess) => {
      const known: Record<string, string> = {
        backend: t("Backend"),
        web: t("Frontend"),
        sandbox: t("Sandbox"),
        supervisor: t("Supervisor"),
        other: t("Other"),
      };
      const name = known[row.label] ?? row.label;
      return row.count > 1 ? `${name} ×${row.count}` : name;
    },
    [t],
  );

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const res = await apiFetch(apiUrl("/api/system/memory"));
        if (cancelled) return;
        if (res.ok) setUsage((await res.json()) as MemoryUsage);
      } catch {
        // 一次失败的探测不值得每 10 秒写一条控制台记录；状态条只需
        // 保留上一次读数，直到下一次轮询成功。
      }
      if (!cancelled) timer = setTimeout(poll, POLL_MS);
    };

    // 对隐藏标签页轮询会让每个用户每 10 秒白费一次请求，去获取一个
    // 没人在看的数字；标签页恢复可见时立即读取一次，保证数值新鲜。
    const onVisibility = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else if (timer === null) {
        void poll();
      }
    };

    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!usage?.available) return null;

  const ratio = usage.usage_ratio ?? null;
  const percent = ratio == null ? null : Math.max(Math.round(ratio * 100), 1);
  const used = formatBytes(usage.total_rss_bytes);
  const summary =
    percent == null || !usage.limit_bytes
      ? used
      : t("{{used}} · {{percent}}% of {{total}}", {
          used,
          percent,
          total: formatBytes(usage.limit_bytes),
        });

  return (
    <Fragment>
      <StatusStripDivider />
      <div className="flex items-center gap-2.5">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${pressureDotClass(ratio)}`}
        />
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-medium leading-none tracking-tight text-[var(--foreground)]">
            {t("System memory")}
          </span>
          <span className="text-[12px] leading-none tabular-nums text-[var(--muted-foreground)]">
            {summary}
          </span>
        </div>
      </div>

      <StatusStripDivider />
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5 text-[12px] leading-none text-[var(--muted-foreground)]">
        {(usage.processes ?? []).map((row) => (
          <span key={row.label} className="tabular-nums">
            {roleLabel(row)}{" "}
            <span className="text-[var(--foreground)]/70">
              {formatBytes(row.rss_bytes)}
            </span>
          </span>
        ))}
        <span className="tabular-nums">
          {usage.limit_source === "cgroup"
            ? t("Container available")
            : t("System available")}{" "}
          <span className="text-[var(--foreground)]/70">
            {formatBytes(usage.available_bytes)}
          </span>
        </span>
        {usage.partial && (
          <Tooltip
            label={t(
              "Only the backend and its own children. Start Lore through the launcher to include the web server.",
            )}
            side="top"
          >
            <span role="note" tabIndex={0}>{t("(backend only)")}</span>
          </Tooltip>
        )}
      </div>
    </Fragment>
  );
}
