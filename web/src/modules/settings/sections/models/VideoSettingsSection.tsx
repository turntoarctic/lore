import { useTranslation } from "react-i18next";
import { ModelsWorkspace } from "@/widgets/settings/ModelsWorkspace";
import { SettingsPageHeader } from "@/widgets/settings/shared";
export default function VideoSettingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Multimodal generation")}
        description={t(
          "Manage image and video generation models using saved providers.",
        )}
      />
      <ModelsWorkspace page="multimodal" initialService="videogen" />
    </div>
  );
}
