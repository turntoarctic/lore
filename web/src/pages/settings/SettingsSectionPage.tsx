import SettingsPageContent from "@/widgets/settings/SettingsPageContent";
import { useParams } from "@/router/navigation";

/** 设置分区页：动态段经路由桥接层获取。 */
export default function SettingsSectionPage() {
  const { section } = useParams<{ section: string }>();
  return <SettingsPageContent section={section} />;
}
