import { useTranslation } from "react-i18next";

import { ModelsWorkspace } from "@/widgets/settings/ModelsWorkspace";
import { ModelSectionGuideBanner } from "@/widgets/settings/ModelSectionGuideBanner";
import { SettingsPageHeader } from "@/widgets/settings/shared";

import { FallbackChainEditor } from "./FallbackChainEditor";

export default function LlmSettingsPage() {
  const { t } = useTranslation();

  return (
    <div>
      <SettingsPageHeader
        title={t("Language models")}
        description={t(
          "Manage language models and their context, capabilities, and connection tests.",
        )}
      />
      <ModelSectionGuideBanner kind="llm" />
      <FallbackChainEditor />
      <ModelsWorkspace page="llm" />
    </div>
  );
}
