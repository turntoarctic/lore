/** Connected agents / MCP (planned): third-party agents and standard tool
 *  protocols join through the protocol seams in core/protocols.py.
 *  Planned page until the account-level integration lands. */
import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import PlannedPage from "@/components/layout/planned-page";

export default function PartnersPage() {
  const { t } = useTranslation();
  return (
    <PlannedPage
      icon={<Bot size={18} strokeWidth={1.7} className="text-muted-foreground" />}
      title={t("partners.title")}
      description={t("partners.description")}
    >
      <p className="max-w-md text-xs text-muted-foreground">{t("partners.plan_note")}</p>
    </PlannedPage>
  );
}