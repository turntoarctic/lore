import { useTranslation } from "react-i18next";

import { ProvidersWorkspace } from "@/widgets/settings/ProvidersWorkspace";
import { ModelSectionGuideBanner } from "@/widgets/settings/ModelSectionGuideBanner";
import { SettingsPageHeader } from "@/widgets/settings/shared";

export default function ConnectionsSettingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Providers")}
        description={t(
          "Manage provider names, URLs, and credentials. Configure models on their own pages.",
        )}
      />
      <ModelSectionGuideBanner kind="connections" />
      <ProvidersWorkspace />
    </div>
  );
}
