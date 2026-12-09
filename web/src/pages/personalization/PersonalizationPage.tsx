/** Account-level personalization hub, laid out on the dashboard pattern:
 *  the real language setting card (account scope) plus honestly badged
 *  persona/skill cards. Clicking the language card toggles zh/en and
 *  shows the current value in the count slot. */
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Languages, Plug, Sparkles, Wrench } from "lucide-react";
import { FeaturePage, PageHeader, PAGE_SECTION_TITLE_CLASS, pageGridClass } from "@/components/layout/feature-page";
import i18n from "../../i18n";

export default function PersonalizationPage() {
  const { t, i18n: i18nInstance } = useTranslation();
  const current = i18nInstance.language === "en" ? "English" : "中文";
  const toggleLang = () => {
    const next = i18nInstance.language === "en" ? "zh-CN" : "en";
    void i18n.changeLanguage(next);
    localStorage.setItem("lore-lang", next);
  };
  const planned = [
    { labelKey: "personalization.personas", descKey: "personalization.personas_desc", icon: Sparkles },
    { labelKey: "personalization.skills", descKey: "personalization.skills_desc", icon: Wrench },
    { labelKey: "personalization.mcp", descKey: "personalization.mcp_desc", icon: Plug },
  ];
  return (
    <FeaturePage>
      <PageHeader
        icon={Sparkles}
        title={t("personalization.title")}
        description={t("personalization.description")}
        meta={<span>{t("personalization.meta")}</span>}
      />
      <div className="space-y-9">
        <section>
          <h2 className={"mb-3 " + PAGE_SECTION_TITLE_CLASS}>{t("personalization.section_language")}</h2>
          <div className={pageGridClass(2)}>
              <button
                type="button"
                onClick={toggleLang}
                className="group relative flex flex-col rounded-xl border border-border bg-card p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-[0_6px_20px_-12px_rgba(0,0,0,0.25)]"
              >
                <div className="flex items-start gap-3">
                  <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <Languages size={18} strokeWidth={1.7} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[14.5px] font-medium leading-tight tracking-tight text-foreground">
                      {t("personalization.language")}
                    </h3>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="text-[20px] font-semibold leading-none tabular-nums text-foreground">{current}</span>
                    </div>
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="shrink-0 text-muted-foreground/40 transition-colors group-hover:text-foreground"
                  />
                </div>
                <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
                  {t("personalization.language_blurb")}
                </p>
              </button>
          </div>
        </section>
        <section>
          <h2 className={"mb-3 " + PAGE_SECTION_TITLE_CLASS}>{t("personalization.section_planned")}</h2>
          <div className={pageGridClass(2)}>
            {planned.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.labelKey}
                  className="group relative flex flex-col rounded-xl border border-border/70 bg-card/60 p-4 opacity-85"
                >
                  <div className="flex items-start gap-3">
                    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Icon size={18} strokeWidth={1.7} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-[14.5px] font-medium leading-tight tracking-tight text-foreground/80">
                        {t(card.labelKey)}
                      </h3>
                      <span className="mt-1 inline-block rounded-full border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {t("badge.planned")}
                      </span>
                    </div>
                  </div>
                  <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">{t(card.descKey)}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </FeaturePage>
  );
}