import { useTranslation } from "react-i18next";
import { TaskModelsWorkspace } from "@/widgets/settings/TaskModelsWorkspace";
import { ModelSectionGuideBanner } from "@/widgets/settings/ModelSectionGuideBanner";
import { SettingsPageHeader } from "@/widgets/settings/shared";
export default function TaskModelsSettingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <SettingsPageHeader
        title={t("Task models")}
        description={t(
          "The model behind the calls Lore makes on its own — titles, suggestions, lookups. Set one for all of them, or give a task its own.",
        )}
      />
      <ModelSectionGuideBanner kind="task-models" />
      <TaskModelsWorkspace />
    </div>
  );
}
