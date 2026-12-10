import { useTranslation } from "react-i18next";

import MemoryUsageItem from "@/widgets/settings/MemoryUsageItem";
import { useSettings } from "@/modules/settings/store/SettingsStore";
import { statusDotClass } from "@/widgets/settings/shared";
import { RuntimeHealthCard, useRuntimeStatus } from "@/modules/runtime-status";

/**
 * 设置中心的常驻状态模块 —— 原先的 `/settings#status` 页面降格为一条
 * 始终可见的状态条。
 *
 * 范围刻意收窄：后端是否在线，以及它在消耗什么。原先放在这里的
 * LLM / 嵌入 / 搜索项只是重复了模型页和聊天页已有的内容，因此这条
 * 状态条现在只承载其他设置页面都不显示的两个运行时事实。
 *
 * 紧凑、左对齐、发丝线分隔的条目 —— 不用拉伸的网格或大写小眉题
 * （CJK 在有字间距时阅读效果很差）。
 */
export default function SettingsStatusPanel() {
  const { t } = useTranslation();
  const { status } = useSettings();
  const runtime = useRuntimeStatus();

  const online = status?.backend.status === "online";

  return (
    <section
      data-tour="tour-status"
      className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-y border-[var(--border)]/60 py-2.5"
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass(online, false)}`}
        />
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-medium leading-none tracking-tight text-[var(--foreground)]">
            {t("Backend")}
          </span>
          <span className="text-[12px] leading-none text-[var(--muted-foreground)]">
            {online ? t("Online") : t("Checking")}
          </span>
        </div>
      </div>
      <RuntimeHealthCard snapshot={runtime} compact />
      <MemoryUsageItem />
    </section>
  );
}
