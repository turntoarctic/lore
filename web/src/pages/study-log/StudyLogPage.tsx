/** Study log (planned): daily study records and review. Planned page until
 *  the log domain lands. */
import { useTranslation } from "react-i18next";
import { BookOpen } from "lucide-react";
import PlannedPage from "@/components/layout/planned-page";

export default function StudyLogPage() {
  const { t } = useTranslation();
  return (
    <PlannedPage
      icon={<BookOpen size={18} strokeWidth={1.7} className="text-muted-foreground" />}
      title={t("journal.title")}
      description={t("journal.description")}
    >
      <p className="max-w-md text-xs text-muted-foreground">{t("journal.plan_note")}</p>
    </PlannedPage>
  );
}
