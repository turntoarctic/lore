import { useModules, moduleRouteAvailable } from "@/hooks/useModules";
import { useTranslation } from "react-i18next";
import { usePathname } from "@/router/navigation";

import { capabilityForPath } from "@/utils/capability-routes";

import { RequireCapability } from "./RequireCapability";

/**
 * 路由级门控：按当前路径推导所需能力，未具备时锁定页面。每个登录后的
 * 布局分组挂载一次，直接输入 URL 访问受限功能同样被覆盖。
 *
 * 后端不可达（/api/modules 拉取失败）时不再整页拦截，而是降级为
 * 「本地模式」：放行渲染并显示横幅，设置里的本地偏好（语言、主题等）
 * 仍可正常使用；点击重试可在后端就绪后恢复门控。
 */
export default function CapabilityGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const capability = capabilityForPath(pathname);
  const { modules, error, reload } = useModules();
  const { t } = useTranslation();
  if (error) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color-mix(in_srgb,var(--warning,#f59e0b)_40%,transparent)] bg-[color-mix(in_srgb,var(--warning,#f59e0b)_14%,transparent)] px-4 py-2 text-sm text-[var(--foreground)]">
          <span>
            {t(
              "Backend unreachable — running in local mode. Some features need the API server.",
            )}
          </span>
          <button
            type="button"
            onClick={reload}
            className="shrink-0 rounded-md border border-current px-2 py-1 text-xs font-medium hover:opacity-80"
          >
            {t("Retry")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    );
  }
  if (!modules) return <div aria-busy="true">{t("Loading...")}</div>;
  if (!moduleRouteAvailable(pathname, modules)) {
    return <p className="p-6">{t("This module is not installed or is disabled.")}</p>;
  }
  return (
    <RequireCapability capability={capability}>{children}</RequireCapability>
  );
}
