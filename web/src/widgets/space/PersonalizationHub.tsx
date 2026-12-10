import { useTranslation } from "react-i18next";
import { FeaturePage } from "@/widgets/layout/FeaturePage";
import SpaceDashboard from "@/widgets/space/SpaceDashboard";
import { PERSONALIZATION_GROUPS } from "@/widgets/space/dashboard-groups";
import { PersonalizationShelfIcon } from "@/widgets/sidebar/ShelfIcons";

/** The account's own shelf: the same in every workspace. */
export function PersonalizationHub() {
  const { t } = useTranslation();
  return (
    <FeaturePage>
      <SpaceDashboard
        icon={PersonalizationShelfIcon}
        title={t("navigation.personalization")}
        description={t("navigation.personalizationIntro")}
        groups={PERSONALIZATION_GROUPS}
      />
    </FeaturePage>
  );
}
