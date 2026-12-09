/** Learning hub, laid out 1:1 on the reference LearningDashboard:
 *  filter pill row (rounded-full chips + right-aligned search), a surfaces
 *  section on the shared page grid (reference LearningCard anatomy:
 *  muted/45 card, 40px icon tile, truncate title, 2-line subtitle, right
 *  status column), and the dashed empty state for records. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Compass, Dices, Footprints, BookMarked, PanelsTopLeft, GraduationCap } from "lucide-react";
import { FeaturePage, PageHeader, PAGE_SECTION_TITLE_CLASS, pageGridClass } from "@/components/layout/feature-page";
import { PATH_OF } from "@/lib/views";

interface Surface {
  key: string;
  nameKey: string;
  descKey: string;
  icon: typeof Compass;
  status: "next" | "planned";
}

const SURFACES: Surface[] = [
  { key: "map", nameKey: "learning.map", descKey: "learning.map_desc", icon: Compass, status: "next" },
  { key: "practice", nameKey: "learning.practice", descKey: "learning.practice_desc", icon: Dices, status: "next" },
  { key: "mastery", nameKey: "learning.mastery", descKey: "learning.mastery_desc", icon: Footprints, status: "planned" },
  { key: "books", nameKey: "learning.books", descKey: "learning.books_desc", icon: BookMarked, status: "planned" },
  { key: "reading", nameKey: "learning.reading", descKey: "learning.reading_desc", icon: PanelsTopLeft, status: "planned" },
];

export default function LearningPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [kind, setKind] = useState<string>("all");
  const [query, setQuery] = useState("");

  const visible = useMemo(
    () =>
      SURFACES.filter(
        (surface) =>
          (kind === "all" || surface.key === kind) &&
            t(surface.nameKey).toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [kind, query, t],
  );

  return (
    <FeaturePage>
      <PageHeader
        icon={GraduationCap}
        title={t("learning.title")}
        description={t("learning.description")}
        meta={<span>{t("learning.surface_count", { count: SURFACES.length })}</span>}
      />

      {/* 过滤药丸 + 右侧搜索(参考页同位) */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("learning.filter")}>
          {[
            { key: "all", labelKey: "learning.filter_all" },
            ...SURFACES.map((surface) => ({ key: surface.key, labelKey: surface.nameKey })),
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              aria-pressed={kind === pill.key}
              onClick={() => setKind(pill.key)}
              className={
                "rounded-full px-3 py-1.5 text-xs transition-colors " +
                (kind === pill.key
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted/60")
              }
            >
              {t(pill.labelKey)}
            </button>
          ))}
        </div>
        <input
          aria-label={t("knowledge.search_documents")}
          placeholder={t("learning.search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="ml-auto h-9 rounded-lg border border-border bg-transparent px-3 text-xs outline-none focus:border-ring"
        />
      </div>

      {/* 学习功能:参考 LearningCard 解构(muted/45 卡 + 40px 图标块) */}
      <section aria-labelledby="learning-surfaces" className="mb-9">
        <h2 id="learning-surfaces" className={"mb-3 " + PAGE_SECTION_TITLE_CLASS}>
          {t("learning.section_surfaces")}
        </h2>
        <div className={pageGridClass(2)}>
          {visible.map((surface) => {
            const Icon = surface.icon;
            // 练习已落地:整卡可点跳题库;其余保持规划占位
            const jump = surface.key === "practice";
            const TitleTag = jump ? "span" : "h3";
            const body = (
              <>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <Icon size={19} />
                </span>
                <div className="min-w-0 flex-1 text-left">
                  <TitleTag className="block truncate text-sm font-medium">{t(surface.nameKey)}</TitleTag>
                  <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t(surface.descKey)}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span
                    className={
                      "rounded-full px-1.5 py-0.5 text-[10px] " +
                      (surface.status === "next"
                        ? "bg-primary/10 text-foreground"
                        : "border text-muted-foreground")
                    }
                  >
                    {t(surface.status === "next" ? "badge.next" : "badge.planned")}
                  </span>
                </div>
              </>
            );
            const cardClass =
              "group flex min-w-0 items-center gap-3 rounded-xl bg-muted/45 p-4 transition hover:bg-muted/80";
            return jump ? (
              <button key={surface.key} type="button" onClick={() => navigate(PATH_OF.practice)} className={cardClass + " cursor-pointer"}>
                {body}
              </button>
            ) : (
              <div key={surface.key} className={cardClass}>
                {body}
              </div>
            );
          })}
          {visible.length === 0 && (
            <div className="col-span-full py-6 text-center text-sm text-muted-foreground">
              {t("sidebar.no_matches")}
            </div>
          )}
        </div>
      </section>

      {/* 记录空态(虚线卡,参考 EmptyState) */}
      <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
        <h2 className="text-lg font-semibold">{t("learning.empty_title")}</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
          {t("learning.empty_description")}
        </p>
      </div>

      <p className="mt-5 text-[11px] text-muted-foreground">{t("learning.principle")}</p>
    </FeaturePage>
  );
}