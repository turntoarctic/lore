/** Question bank (planned): generate/answer/review questions with SRS-lite
 *  scheduling. Placeholder until the practice workstation UI lands; the
 *  backend domain (lore/practice) is already wired. */
import { useTranslation } from "react-i18next";
import { ListChecks } from "lucide-react";
import PlannedPage from "@/components/layout/planned-page";

export default function PracticePage() {
  const { t } = useTranslation();
  return (
    <PlannedPage
      icon={<ListChecks size={18} strokeWidth={1.7} className="text-muted-foreground" />}
      title={t("practice.title")}
      description={t("practice.description")}
    >
      <p className="max-w-md text-xs text-muted-foreground">{t("practice.plan_note")}</p>
    </PlannedPage>
  );
}
