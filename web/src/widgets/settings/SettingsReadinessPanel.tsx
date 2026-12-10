import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "@/router/link";
import { ArrowUpRight, Check, Loader2, RefreshCcw } from "lucide-react";
import { useTranslation } from "react-i18next";

import ProviderIcon from "@/widgets/common/ProviderIcon";
import { settingsAnchorHref } from "@/modules/settings/navigation/settings-nav";
import {
  currentDiagnosticsResult,
  getActiveModel,
  getActiveProfile,
  useSettings,
  type Catalog,
  type DiagnosticsResult,
  type ServiceName,
} from "@/modules/settings/store/SettingsStore";
import {
  EXPLAINED_DETAIL_CODES,
  fetchSettingsReadiness,
  groupReadinessRows,
  isProminentReadinessRow,
  readinessRowHref,
  readinessRowSeverity,
  type ReadinessSeverity,
  type ReadinessState,
  type SettingsReadinessRow,
  type SettingsReadinessSnapshot,
} from "@/utils/settings-readiness";

/** 使用带颜色的文字而非填充徽章：26 个绿色徽章是一堵墙，不是报告。 */
const STATE_TONES: Record<ReadinessState, string> = {
  enabled_verified: "text-emerald-600 dark:text-emerald-400",
  available_disabled: "text-[var(--muted-foreground)]",
  unavailable: "text-[var(--muted-foreground)] opacity-60",
  misconfigured: "text-amber-600 dark:text-amber-400",
  not_selected: "text-[var(--muted-foreground)] opacity-60",
};

const SEVERITY_TONES: Record<ReadinessSeverity, string> = {
  blocker: "text-amber-700 dark:text-amber-300",
  warning: "text-amber-600 dark:text-amber-400",
  suggestion: "text-[var(--muted-foreground)]",
};

const CATALOG_SERVICES = new Set<string>([
  "llm",
  "task",
  "embedding",
  "search",
  "tts",
  "stt",
  "imagegen",
  "videogen",
]);

type PanelRow = SettingsReadinessRow & {
  href: string | null;
  /** 该行当前解析到的模型（或搜索供应商）。 */
  model: string;
  /** 模型旁图标所用的供应商键。 */
  provider: string;
};

/**
 * 把服务器行与本浏览器所知的信息合并。
 *
 * 服务器刻意不报告模型名称，也看不到从本页发起的连接测试 —— 因此它
 * 称为"已验证"的服务，可能就在这里刚刚测试失败。这两个事实应放在
 * 同一行上。
 */
function refineRow(
  row: SettingsReadinessRow,
  catalog: Catalog,
  diagnosticsResults: Partial<Record<ServiceName, DiagnosticsResult>>,
): PanelRow {
  const refined: PanelRow = {
    ...row,
    href: readinessRowHref(row.id),
    model: "",
    provider: "",
  };
  if (!row.id.startsWith("catalog.")) return refined;
  const name = row.id.slice("catalog.".length);
  if (!CATALOG_SERVICES.has(name)) return refined;

  const service = name as ServiceName;
  const profile = getActiveProfile(catalog, service);
  refined.provider =
    (service === "search" ? profile?.provider : profile?.binding) ?? "";
  refined.model =
    service === "search"
      ? (profile?.provider ?? "")
      : (getActiveModel(catalog, service)?.model ?? "");
  if (
    currentDiagnosticsResult(catalog, service, diagnosticsResults)?.state ===
    "failed"
  ) {
    refined.state = "misconfigured";
    refined.detail_code = "connection_test_failed";
  }
  return refined;
}

/**
 * 当前设置实际能运行什么。
 *
 * 这是设置中心唯一的状态模块：它吸收了原先的"需要关注"和"模型服务"
 * 两个列表，让一个服务的模型、最近一次测试结果，以及是否有下游依赖
 * 它，都能在同一行上读到。
 *
 * 它建立在一条规则之上：可选能力就是可选的。Lore 默认不配置语音、
 * 图像和视频服务且其工具保持开启 —— 把这标记为故障会训练人们无视
 * 整个面板。只有安装确实需要的能力，或已配置但现在失败的能力，才
 * 允许发出警示。
 */
export default function SettingsReadinessPanel({
  enabled,
}: {
  enabled: boolean;
}) {
  const { t } = useTranslation();
  const { catalog, diagnosticsResults, draftState } = useSettings();
  const [snapshot, setSnapshot] = useState<SettingsReadinessSnapshot | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  // 为每个已登录用户获取快照：数据是信息性的，只读用户与编辑者一样
  // 需要看到它。``enabled`` 属性只控制交互控件（手动刷新按钮和关注
  // 行的"打开"链接），只读用户反正无法操作它们。无条件加载也让
  // tests/e2e/settings-navigation.audit.ts 的 Playwright 审计保持真实：
  // 它 mock 了 ``/api/settings/readiness``，并期望无论 catalogEditable
  // 如何该部分都渲染 mock 的矩阵。
  const refresh = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setSnapshot(await fetchSettingsReadiness());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rows = useMemo(
    () =>
      (snapshot?.rows ?? []).map((row) =>
        refineRow(row, catalog, diagnosticsResults),
      ),
    [snapshot, catalog, diagnosticsResults],
  );
  const groups = useMemo(() => groupReadinessRows(rows), [rows]);

  // 所有值得采取行动的内容，紧迫者在前：安装所需项、出故障项、没人
  // 应用的草稿，最后是纯建议项。
  const attention = useMemo(() => {
    const items: {
      key: string;
      severity: ReadinessSeverity;
      label: string;
      detail: string;
      href: string | null;
    }[] = [];
    for (const row of rows) {
      const severity = readinessRowSeverity(row);
      if (!severity) continue;
      items.push({
        key: row.id,
        severity,
        label: t(row.label),
        detail: detailText(t, row.detail_code),
        href: row.href,
      });
    }
    items.sort((left, right) =>
      left.severity === right.severity ? 0 : left.severity === "blocker" ? -1 : 1,
    );
    if (draftState !== "clean") {
      items.push({
        key: "draft",
        severity: "warning",
        label: t("readiness.attention.draft"),
        detail:
          draftState === "saved"
            ? t("readiness.attention.draftSaved")
            : t("readiness.attention.draftUnsaved"),
        href: settingsAnchorHref("llm"),
      });
    }
    for (const notice of snapshot?.notices ?? []) {
      if (notice.severity !== "suggestion") continue;
      const row = rows.find((item) => item.id === notice.row_id);
      items.push({
        key: `${notice.code}:${notice.row_id}`,
        severity: "suggestion",
        label: row ? t(row.label) : t(`readiness.section.${notice.section}`),
        detail: detailText(t, notice.code),
        href: row?.href ?? null,
      });
    }
    return items;
  }, [rows, snapshot, draftState, t]);
  // 无条件渲染：只读用户同样受益于看到就绪状态，只是没有他们无法
  // 使用的交互控件。
  const summary = snapshot
    ? [
        t("readiness.summary.ready", { n: snapshot.summary.enabled_verified }),
        snapshot.summary.available_disabled > 0 &&
          t("readiness.summary.available", {
            n: snapshot.summary.available_disabled,
          }),
        snapshot.summary.unavailable + snapshot.summary.not_selected > 0 &&
          t("readiness.summary.idle", {
            n: snapshot.summary.unavailable + snapshot.summary.not_selected,
          }),
      ]
        .filter(Boolean)
        .join(" · ")
    : t("readiness.blurb");

  return (
    <section className="mt-8" aria-labelledby="capability-readiness-title">
      <header className="mb-2 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2
            id="capability-readiness-title"
            className="text-[15px] font-semibold tracking-tight text-[var(--foreground)]"
          >
            {t("readiness.title")}
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--muted-foreground)]">
            {summary}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading || !enabled}
          aria-label={t("readiness.refresh")}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCcw className="h-3 w-3" />
          )}
          {t("readiness.refresh")}
        </button>
      </header>

      <div className="border-t border-[var(--border)]/60">
        {error && (
          <p role="alert" className="py-3 text-[12.5px] text-amber-600">
            {t("readiness.error")}
          </p>
        )}

        {!snapshot && !error && (
          <p className="flex items-center gap-2 py-3 text-[12.5px] text-[var(--muted-foreground)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t("readiness.loading")}
          </p>
        )}

        {snapshot && (
          <>
            {/* 与下方的每个分组同名，使这一行既出现在这里也出现在其
                所属分组的内容读起来像摘要，而不是同一行被打印两次。 */}
            <h3 className="pt-3 pb-1 text-[12px] font-medium text-[var(--muted-foreground)]">
              {t("readiness.attention.title")}
            </h3>
            {attention.length === 0 ? (
              <p className="flex items-center gap-2 border-t border-[var(--border)]/50 py-2.5 text-[12.5px] text-[var(--muted-foreground)]">
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                {t("readiness.attention.none")}
              </p>
            ) : (
              <ul className="border-t border-[var(--border)]/50">
                {attention.map((item) => (
                  <li
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 border-b border-[var(--border)]/50 py-2.5"
                  >
                    <span className="min-w-0 text-[12.5px] text-[var(--foreground)]">
                      <span className={SEVERITY_TONES[item.severity]}>
                        {item.label}
                      </span>
                      {/* 没有对应句子的代码绝不能留下悬空的分隔符 ——
                          标签本身已经独立成义。 */}
                      {item.detail && (
                        <span className="text-[var(--muted-foreground)]">
                          {" · "}
                          {item.detail}
                        </span>
                      )}
                    </span>
                    {item.href && enabled && (
                      <Link
                        href={item.href}
                        className="inline-flex items-center gap-1 text-[11.5px] text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
                      >
                        {t("readiness.attention.open")}
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div data-testid="settings-readiness-matrix">
              {groups.map(([section, sectionRows]) => (
                <ReadinessGroup
                  key={section}
                  section={section}
                  rows={sectionRows}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function detailText(t: (key: string) => string, code: string): string {
  return EXPLAINED_DETAIL_CODES.has(code) ? t(`readiness.detail.${code}`) : "";
}

function ReadinessGroup({
  section,
  rows,
}: {
  section: string;
  rows: PanelRow[];
}) {
  const { t } = useTranslation();
  const prominent = rows.filter(isProminentReadinessRow);
  const folded = rows.filter((row) => !isProminentReadinessRow(row));
  const ready = rows.filter((row) => row.state === "enabled_verified").length;

  return (
    <div className="pt-4">
      <div className="flex items-baseline justify-between gap-3 pb-1">
        <h3 className="text-[12px] font-medium text-[var(--muted-foreground)]">
          {t(`readiness.section.${section}`)}
        </h3>
        {ready > 0 && (
          <span className="text-[11px] text-[var(--muted-foreground)] opacity-70">
            {t("readiness.group.ready", { n: ready })}
          </span>
        )}
      </div>
      <ul className="border-t border-[var(--border)]/50">
        {prominent.map((row) => (
          <ReadinessRow key={row.id} row={row} />
        ))}
      </ul>
      {folded.length > 0 && (
        // 没人开启的可选能力：只差一行就能看到，但绝不碍事。
        // 原生 details 折叠 —— 无状态、无动画、可用键盘操作。
        <details className="group">
          <summary className="cursor-pointer list-none py-2 text-[11.5px] text-[var(--muted-foreground)] transition-colors marker:content-none hover:text-[var(--foreground)]">
            {t("readiness.group.folded", { n: folded.length })}
          </summary>
          <ul className="border-t border-[var(--border)]/50 pb-1">
            {folded.map((row) => (
              <ReadinessRow key={row.id} row={row} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ReadinessRow({ row }: { row: PanelRow }) {
  const { t } = useTranslation();
  const severity = readinessRowSeverity(row);
  const detail = row.state === "enabled_verified" ? "" : detailText(t, row.detail_code);
  const label = t(row.label);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-b border-[var(--border)]/40 py-2">
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {row.href ? (
          <Link
            href={row.href}
            className="text-[12.5px] text-[var(--foreground)] transition-opacity hover:opacity-70"
          >
            {label}
          </Link>
        ) : (
          <span className="text-[12.5px] text-[var(--foreground)]">
            {label}
          </span>
        )}
        {detail && (
          <span className="text-[11.5px] text-[var(--muted-foreground)]">
            {detail}
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        {row.model && (
          <span className="flex min-w-0 items-center gap-1.5">
            {row.provider && <ProviderIcon provider={row.provider} size={12} />}
            <span className="truncate font-mono text-[11px] text-[var(--muted-foreground)]">
              {row.model}
            </span>
          </span>
        )}
        <span
          className={`shrink-0 text-[11px] ${
            severity ? SEVERITY_TONES[severity] : STATE_TONES[row.state]
          }`}
        >
          {t(`readiness.state.${row.state}`)}
        </span>
      </span>
    </li>
  );
}
