import Tooltip from "@/core/ui/Tooltip";
import { PageContainer } from "@/widgets/layout/FeaturePage";
import { Loader2, Save, Undo2, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/modules/settings/store/SettingsStore";

/** 唯一且明确的保存界面，只在工作存在时可见。 */
export function SettingsToolbar() {
  const { t } = useTranslation();
  const {
    draftState,
    saving,
    applying,
    saveDraft,
    applyCatalog,
    discardDraft,
    toast,
  } = useSettings();
  const busy = saving || applying;
  if (draftState === "clean")
    return toast ? (
      <div
        role="status"
        className="shrink-0 border-t border-[color-mix(in_srgb,var(--border)_50%,transparent)] px-5 py-3 text-center text-xs text-[var(--muted-foreground)]"
      >
        {toast}
      </div>
    ) : null;
  return (
    <div
      data-tour="tour-actions"
      // 上方的滚动容器保留了 `scrollbar-gutter: stable`，这会让它的内容盒
      // 缩窄一个滚动条宽度。工具栏是它的兄弟元素，因此必须保留相同的
      // gutter，否则其列会相对它所固定的内容偏离半个滚动条。
      // `overflow-y-auto` 在没有溢出内容时只是把盒子变成滚动容器使
      // gutter 生效 —— 实际永远不会滚动。
      className="shrink-0 overflow-y-auto border-t border-[var(--border)] bg-[var(--background)] [scrollbar-gutter:stable]"
    >
      {/* 与其固定的页面同一列：工具栏以前横跨整个面板，而内容被限宽并
          居中，导致其状态文字和"应用"按钮落在内容列之外约 30-40px。 */}
      <PageContainer
        spacing="toolbar"
        maxWidth="max-w-[780px]"
        gutter="px-6 md:px-8"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="min-w-0" role="status">
          <p className="text-[13px] font-medium">
            {draftState === "saved"
              ? t("Draft not applied yet")
              : t("Unsaved changes")}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
            {toast || t("Applies pending changes across all settings pages.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={discardDraft}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-[var(--muted-foreground)] hover:bg-[var(--accent)] disabled:opacity-40"
          >
            <Undo2 size={14} />
            {t("Discard")}
          </button>
          <Tooltip label={t("Store these changes without putting them into effect.")} side="top">
            <button
              type="button"
              onClick={() => void saveDraft()}
              disabled={busy || draftState !== "unsaved"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-xs disabled:opacity-40"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              {t("Save draft")}
            </button>
          </Tooltip>
          <button
            type="button"
            onClick={applyCatalog}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--foreground)] px-3 py-2 text-xs font-medium text-[var(--background)] transition-transform duration-150 active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100"
          >
            {applying ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Check size={14} />
            )}
            {t("Apply changes")}
          </button>
        </div>
      </PageContainer>
    </div>
  );
}
