/** Reading notes (planned): block editor with anchors back to document
 *  passages and chat sources. Planned page until the anchoring pipeline
 *  lands. */
import { useTranslation } from "react-i18next";
import { PenLine } from "lucide-react";
import PlannedPage from "@/components/layout/planned-page";

export default function NotesPage() {
  const { t } = useTranslation();
  return (
    <PlannedPage
      icon={<PenLine size={18} strokeWidth={1.7} className="text-muted-foreground" />}
      title={t("notes.title")}
      description={t("notes.description")}
    >
      <p className="max-w-md text-xs text-muted-foreground">{t("notes.plan_note")}</p>
    </PlannedPage>
  );
}
