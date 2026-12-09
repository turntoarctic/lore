/** Shared scaffold for roadmap features: FeaturePage + PageHeader with
 *  the dashed empty card stating the feature is planned. No fake UI.
 *  Layout mirrors the reference empty state (dashed border, centered
 *  serif-weight title, muted description, badge). */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FeaturePage, PageHeader } from "./feature-page";

interface PlannedPageProps {
  icon: ReactNode;
  title: string;
  description: string;
  meta?: string;
  children?: ReactNode;
}

export default function PlannedPage({
  icon,
  title,
  description,
  meta,
  children,
}: PlannedPageProps) {
  const { t } = useTranslation();
  return (
    <FeaturePage>
      <PageHeader
        icon={undefined}
        title={title}
        description={description}
        meta={meta}
      />
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-12 text-center">
        {icon}
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
          {t("badge.planned")}
        </span>
        {children}
      </div>
    </FeaturePage>
  );
}