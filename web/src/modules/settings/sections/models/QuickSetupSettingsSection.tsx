import { useTranslation } from "react-i18next";
import { QuickModelSetupWorkspace } from "@/widgets/settings/QuickModelSetupWorkspace";
import { SettingsPageHeader } from "@/widgets/settings/shared";

export default function QuickSetupSettingsSection() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Quick setup")}
        description={t("quickSetup.header.description")}
      />
      <QuickModelSetupWorkspace />
    </div>
  );
}
