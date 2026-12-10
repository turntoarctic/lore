import { useEffect } from "react";
import { browserStorage } from "@/core/storage";
import { usePathname } from "@/router/navigation";

export const SETTINGS_RETURN_KEY = "lore:settings-return";

/** 仅存于会话的导航状态；绝不触碰用户的配置。 */
export default function SettingsReturnTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (
      !pathname ||
      pathname === "/settings" ||
      pathname.startsWith("/settings/")
    )
      return;
    if (pathname.startsWith("/login") || pathname.startsWith("/register"))
      return;
    // 保留 workspace 参数：从设置返回时留在标签页当时所处的工作区，
    // 而不是切回去。
    const query = new URLSearchParams(window.location.search);
    query.delete("dt_workspace");
    query.delete("workspace");
    try {
      browserStorage.writeRaw(
        "session",
        SETTINGS_RETURN_KEY,
        pathname + (query.size ? `?${query}` : "") + window.location.hash,
      );
    } catch {
      /* 存储可能被禁用。返回首页始终可用。 */
    }
  }, [pathname]);
  return null;
}
