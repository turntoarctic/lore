import { useTranslation } from "react-i18next";
import { ModelsWorkspace } from "@/widgets/settings/ModelsWorkspace";
import { ModelSectionGuideBanner } from "@/widgets/settings/ModelSectionGuideBanner";
import { WebFetchBackendCard } from "@/widgets/settings/WebFetchBackendCard";
import { SettingsPageHeader } from "@/widgets/settings/shared";
export default function SearchSettingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Search")}
        description={t(
          "Configure and test search engines using saved providers.",
        )}
      />
      <ModelSectionGuideBanner kind="search" />
      <ModelsWorkspace page="search" />
      <WebFetchBackendCard />
    </div>
  );
}
