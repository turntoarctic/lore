import { useTranslation } from "react-i18next";
import { ModelsWorkspace } from "@/widgets/settings/ModelsWorkspace";
import { ModelSectionGuideBanner } from "@/widgets/settings/ModelSectionGuideBanner";
import { SettingsPageHeader } from "@/widgets/settings/shared";
export default function MultimodalSettingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Multimodal generation")}
        description={t(
          "Manage image and video generation models using saved providers.",
        )}
      />
      <ModelSectionGuideBanner kind="multimodal" />
      <ModelsWorkspace page="multimodal" />
    </div>
  );
}
