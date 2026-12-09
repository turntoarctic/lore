/** Port of DeepTutor's PageBar: the top of every page - feature crumb on the
 *  left, the open instance and the page's own actions portaled in from the
 *  page (see PageBarSlot). Hidden on phones: their top row already owns it. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePageSlotRef } from "./page-chrome";
import { useDevice } from "@/hooks/use-device";

export function PageBar({ featureLabel }: { featureLabel: ReactNode }) {
  const { t } = useTranslation();
  const { isMobile } = useDevice();
  const instanceRef = usePageSlotRef("instance");
  const metaRef = usePageSlotRef("meta");
  const actionsRef = usePageSlotRef("actions");
  if (isMobile) return null;
  return (
    <nav aria-label={t("shell.location")} className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <span className="text-sm font-medium text-foreground">{featureLabel}</span>
      <div ref={instanceRef} className="flex min-w-0 items-center text-sm text-muted-foreground" />
      <div className="ml-auto flex items-center gap-1">
        <div ref={metaRef} className="flex items-center text-xs text-muted-foreground" />
        <div ref={actionsRef} className="flex items-center gap-1" />
      </div>
    </nav>
  );
}