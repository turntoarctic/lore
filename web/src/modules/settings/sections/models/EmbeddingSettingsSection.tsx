import { useTranslation } from "react-i18next";
import { ModelsWorkspace } from "@/widgets/settings/ModelsWorkspace";
import { ModelSectionGuideBanner } from "@/widgets/settings/ModelSectionGuideBanner";
import { SettingsPageHeader } from "@/widgets/settings/shared";
export default function EmbeddingSettingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Embedding models")}
        description={t(
          "Manage embedding models for retrieval and knowledge bases.",
        )}
      />
      <ModelSectionGuideBanner kind="embedding" />
      <ModelsWorkspace page="embedding" />
    </div>
  );
}
