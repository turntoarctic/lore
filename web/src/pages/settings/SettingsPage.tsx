import { useEffect } from "react";
import { useRouter } from "@/router/navigation";
import { legacySettingsDestination } from "@/modules/settings/navigation/settings-pages";
import { SETTINGS_ANCHOR_EVENT } from "@/modules/settings/navigation/settings-scroll";

/** 在客户端解析升级前的书签：URL 片段不会到达服务器。 */
export default function SettingsPage() {
  const router = useRouter();
  useEffect(() => {
    const navigate = () =>
      router.replace(
        legacySettingsDestination(window.location.hash, window.location.search),
        {
          scroll: false,
        },
      );
    navigate();
    window.addEventListener("hashchange", navigate);
    window.addEventListener(SETTINGS_ANCHOR_EVENT, navigate);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener(SETTINGS_ANCHOR_EVENT, navigate);
    };
  }, [router]);
  return <div className="min-h-48" aria-busy="true" />;
}
