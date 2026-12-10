import { knowledgeBaseRef } from "@/utils/knowledge-helpers";
import Link from "@/router/link";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Database } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLingerExpand } from "@/hooks/use-linger-expand";
import { useOutsideClick } from "@/hooks/use-outside-click";

/**
 * 知识库范围选择器（输入框工具栏）。
 *
 * 折叠为图标的小标签 + 下拉框，因为知识库选择属于同一类状态：
 * 跨轮次持久的会话级检索范围（存储于 session.preferences），
 * 而不是附件那样的一次性引用。将它作为常驻工具栏标签展示
 * ——而不是埋进"+"菜单——让这种粘性一目了然：
 * 激活的范围在每条消息之前位于工具栏中，一键即可更改。
 *
 * 多选：行切换时不关闭，一次即可挑选多个库。
 * 非空选择会给图标染上主色，使激活范围在标签折叠时仍然可见。
 */
export default function KnowledgeSelector({
  knowledgeBases,
  selected,
  onToggle,
  placement = "top",
  pinned = false,
  embedded = false,
}: {
  knowledgeBases: { id?: string; name: string; provenance_label?: string }[];
  selected: string[];
  onToggle: (name: string) => void;
  placement?: "top" | "bottom";
  /** 静置时保持标签可见而不是折叠为图标。
   *  由输入框侧栏设置，那里有容纳它的空间。 */
  pinned?: boolean;
  /** 在共享资源面板内渲染选择器内容。 */
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const [openState, setOpenState] = useState(false);
  const open = embedded || openState;
  const {
    expanded,
    linger,
    triggerProps: lingerProps,
  } = useLingerExpand(open, 1200, pinned);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    // 关闭后让标签保持展开片刻，使刚做出的更改在标签折叠前被看到。
    if (!next) linger();
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");

  // 点击外部时关闭。
  useOutsideClick(rootRef, open, () => setOpen(false));

  const count = selected.length;
  const label =
    count === 0
      ? t("Knowledge")
      : count === 1
        ? (knowledgeBases.find((kb) => knowledgeBaseRef(kb) === selected[0])
            ?.name ?? selected[0])
        : `${count} ${t("knowledge bases")}`;
  const menuPlacementClass =
    placement === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5";

  return (
    <div ref={rootRef} className="relative">
      {/* 静置状态只有数据库图标；悬停（或打开菜单）时滑出范围标签，
          并在离开/选择后停留约 1.2 秒再折叠。
          非空范围会给图标染上主色。 */}
      {!embedded && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-label={t("Select knowledge bases")}
          aria-expanded={open}
          {...lingerProps}
          className={`inline-flex h-8 shrink-0 items-center rounded-lg px-2 text-[14px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
            open
              ? "bg-[var(--muted)] text-[var(--foreground)]"
              : count > 0
                ? "text-[var(--primary)] hover:bg-[var(--primary)]/[0.07]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/55 hover:text-[var(--foreground)]"
          }`}
        >
          <Database size={16} strokeWidth={1.7} className="shrink-0" />
          <span
            className={`flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin-left] duration-300 ease-out ${
              expanded
                ? "ml-1.5 max-w-[160px] opacity-100"
                : "ml-0 max-w-0 opacity-0"
            }`}
          >
            <span className="min-w-0 truncate">{label}</span>
            <ChevronDown
              size={13}
              className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
            />
          </span>
        </button>
      )}

      {open && (
        <div
          className={
            embedded
              ? "w-full"
              : `dt-popup-up absolute right-0 z-50 ${menuPlacementClass} w-[min(280px,calc(100vw-32px))] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover)] shadow-lg backdrop-blur-md`
          }
        >
          {embedded && knowledgeBases.length > 0 && (
            <div className="border-b border-[var(--border)] px-3 py-2">
              <input
                aria-label={t("Search")}
                placeholder={t("Search")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-lg bg-[var(--muted)]/50 px-2 py-2 text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              />
            </div>
          )}

          {knowledgeBases.length === 0 ? (
            <div className="px-3 py-6 text-center text-[12px] text-[var(--muted-foreground)]">
              <p>{t("No knowledge bases available")}</p>
              <Link
                href="/knowledge-bases"
                className="mt-2 inline-flex items-center text-xs text-[var(--primary)] hover:underline"
              >
                {t("Create your first knowledge base")}
              </Link>
            </div>
          ) : (
            <div className="max-h-[280px] overflow-y-auto py-1">
              {knowledgeBases
                .filter((kb) =>
                  kb.name.toLowerCase().includes(query.toLowerCase().trim()),
                )
                .map((kb) => {
                  const active = selected.includes(knowledgeBaseRef(kb));
                  return (
                    <button
                      key={knowledgeBaseRef(kb)}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onToggle(knowledgeBaseRef(kb))}
                      className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors active:bg-[var(--muted)]/70 ${
                        active
                          ? "bg-[var(--primary)]/[0.06]"
                          : "hover:bg-[var(--muted)]/45"
                      }`}
                    >
                      <Database
                        size={15}
                        strokeWidth={1.7}
                        className={`shrink-0 ${
                          active
                            ? "text-[var(--primary)]"
                            : "text-[var(--muted-foreground)]"
                        }`}
                      />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--foreground)]">
                        {kb.name}
                        {kb.provenance_label && (
                          <span className="ml-2 opacity-60">
                            {kb.provenance_label}
                          </span>
                        )}
                      </span>
                      {active && (
                        <Check
                          size={14}
                          strokeWidth={2}
                          className="shrink-0 text-[var(--primary)]"
                        />
                      )}
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
