/** Resources space, laid out 1:1 on the reference SpaceDashboard:
 *  PageHeader over grouped sections; each tile is a real entry point with
 *  a live count (20px tabular number + unit, pulse while loading), the
 *  hover-lift card (border, shadow, -translate-y-0.5) and the corner
 *  arrow. Planned tiles carry the badge instead of a count. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  ClipboardList,
  History,
  Library,
  NotebookPen,
} from "lucide-react";
import { FeaturePage, PageHeader, PAGE_SECTION_TITLE_CLASS, pageGridClass } from "@/components/layout/feature-page";
import { listConversations } from "../chat/api";
import { listDocuments } from "../knowledge/api";
import { PATH_OF, type AppView } from "@/lib/views";

interface Props {
  workspaceId: string;
}

export default function ResourcesPage({ workspaceId }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // 每个入口独立取数:一个慢/失败不拖垮整块(参考页同款行为)
  const [chatCount, setChatCount] = useState<number | undefined>(undefined);
  const [docCount, setDocCount] = useState<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    listConversations(workspaceId)
      .then((items) => {
        if (!cancelled) setChatCount(items.length);
      })
      .catch(() => {});
    listDocuments(workspaceId)
      .then((items) => {
        if (!cancelled) setDocCount(items.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const liveTiles = [
    { view: "chat-history" as AppView, labelKey: "resources.chat_history", unitKey: "resources.unit_conversations", icon: History, count: chatCount, blurbKey: "resources.chat_history_blurb" },
    { view: "knowledge" as AppView, labelKey: "resources.knowledge_center", unitKey: "resources.unit_documents", icon: BookOpen, count: docCount, blurbKey: "resources.knowledge_blurb" },
  ];
  const plannedTiles = [
    { labelKey: "resources.favorites", icon: Archive, blurbKey: "resources.favorites_blurb" },
    { labelKey: "resources.question_bank", icon: ClipboardList, blurbKey: "resources.question_bank_blurb" },
    { labelKey: "resources.journal", icon: NotebookPen, blurbKey: "resources.journal_blurb" },
  ];

  return (
    <FeaturePage>
      <PageHeader
        icon={Library}
        title={t("resources.title")}
        description={t("resources.description")}
      />
      <div className="space-y-9">
        <section>
          <h2 className={"mb-3 " + PAGE_SECTION_TITLE_CLASS}>{t("resources.section_dialogue")}</h2>
          <div className={pageGridClass(2)}>
            {liveTiles.map((tile) => {
              const Icon = tile.icon;
              const loaded = tile.count !== undefined;
              return (
                <button
                  key={tile.view}
                  type="button"
                  onClick={() => navigate(PATH_OF[tile.view])}
                  className="group relative flex flex-col rounded-xl border border-border bg-card p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-[0_6px_20px_-12px_rgba(0,0,0,0.25)]"
                >
                  <div className="flex items-start gap-3">
                    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Icon size={18} strokeWidth={1.7} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-[14.5px] font-medium leading-tight tracking-tight text-foreground">
                        {t(tile.labelKey)}
                      </h3>
                      {tile.unitKey ? (
                        <div className="mt-1 flex items-baseline gap-1.5">
                          {loaded ? (
                            <>
                              <span className="text-[20px] font-semibold leading-none tabular-nums text-foreground">
                                {(tile.count ?? 0).toLocaleString()}
                              </span>
                              <span className="text-[12px] text-muted-foreground">{t(tile.unitKey)}</span>
                            </>
                          ) : (
                            <span className="my-[3px] h-3.5 w-12 animate-pulse rounded bg-muted" />
                          )}
                        </div>
                      ) : null}
                    </div>
                    <ArrowUpRight
                      size={16}
                      className="shrink-0 text-muted-foreground/40 transition-colors group-hover:text-foreground"
                    />
                  </div>
                  <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">{t(tile.blurbKey)}</p>
                </button>
              );
            })}
          </div>
        </section>
        <section>
          <h2 className={"mb-3 " + PAGE_SECTION_TITLE_CLASS}>{t("resources.section_planned")}</h2>
          <div className={pageGridClass(2)}>
            {plannedTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <div
                  key={tile.labelKey}
                  className="group relative flex flex-col rounded-xl border border-border/70 bg-card/60 p-4 opacity-85"
                >
                  <div className="flex items-start gap-3">
                    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Icon size={18} strokeWidth={1.7} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-[14.5px] font-medium leading-tight tracking-tight text-foreground/80">
                        {t(tile.labelKey)}
                      </h3>
                      <span className="mt-1 inline-block rounded-full border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {t("badge.planned")}
                      </span>
                    </div>
                  </div>
                  <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">{t(tile.blurbKey)}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </FeaturePage>
  );
}