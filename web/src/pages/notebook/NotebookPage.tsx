/** Study notebook (planned): notes anchored to document passages and chat
 *  sources via the citations contract. Planned page until the anchoring
 *  pipeline lands. */
import { useTranslation } from "react-i18next";
import { NotebookPen } from "lucide-react";
import PlannedPage from "@/components/layout/planned-page";

export default function NotebookPage() {
  const { t } = useTranslation();
  return (
    <PlannedPage
      icon={<NotebookPen size={18} strokeWidth={1.7} className="text-muted-foreground" />}
      title={t("notebook.title")}
      description={t("notebook.description")}
    >
      <p className="max-w-md text-xs text-muted-foreground">{t("notebook.plan_note")}</p>
    </PlannedPage>
  );
}