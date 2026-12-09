/** Lore sidebar shell: header (workspace menu + search + collapse),
  category tab bar (home / learning / resources shelves, divider, tucked
  account tabs for partners & personalization), and the per-category
  tabpanel inside the panel scroller (scroller wraps the tabpanel, like
  the original). Footer = new-conversation button. Collapses to a 60px
  icon rail; resizable by the right edge; Ctrl/Cmd+K opens the palette. */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronsLeft,
  ChevronsRight,
  CalendarDays,
  Columns3,
  Database,
  MessageCircle,
  BookOpen,
  ListChecks,
  NotebookPen,
  PenLine,
  Plug,
  Search,
  SquarePen,
  Wrench,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import WorkspaceMenu from "./workspace-menu";
import HistoryList from "./history-list";
import CommandPalette from "./command-palette";
import {
  HomeShelfIcon,
  LearningShelfIcon,
  PersonalizationShelfIcon,
  ResourcesShelfIcon,
} from "./shelf-icons";
import { useSidebarDrawer } from "../layout/app-shell";
import { useSidebarResize } from "@/hooks/use-sidebar-resize";
import { useDevice } from "@/hooks/use-device";
import { useChatRuntime } from "@/context/chat-runtime";
import { matchesShortcut, SHORTCUTS, shortcutLabel } from "@/lib/shortcuts";
import {
  CATEGORY_OF,
  WORKSPACE_TABS,
  ACCOUNT_TABS,
  type AppView,
  type SidebarCategory,
} from "@/lib/views";
import type { AuthUser, WorkspaceInfo } from "../../contracts";

interface AppSidebarProps {
  view: AppView;
  onNavigate: (view: AppView) => void;
  workspaceId: string | null;
  workspaces: WorkspaceInfo[];
  activeWorkspaceId: string | null;
  onSwitchWorkspace: (id: string) => void;
  onCreateWorkspace: (name: string) => Promise<WorkspaceInfo>;
  user: AuthUser;
  onLogout: () => void;
}

const RAIL_KEY = "lore-sidebar-collapsed";
const WIDTH_KEY = "lore-sidebar-width";

const TAB_META: Record<
  SidebarCategory,
  { id: string; labelKey: string; Icon: typeof HomeShelfIcon }
> = {
  chat: { id: "ly-category-chat", labelKey: "nav.chat", Icon: HomeShelfIcon },
  learning: {
    id: "ly-category-learning",
    labelKey: "nav.learning",
    Icon: LearningShelfIcon,
  },
  resources: {
    id: "ly-category-resources",
    labelKey: "nav.resources",
    Icon: ResourcesShelfIcon,
  },
  personalization: {
    id: "ly-category-personalization",
    labelKey: "nav.personalization",
    Icon: PersonalizationShelfIcon,
  },
};

export default function AppSidebar({
  view,
  onNavigate,
  workspaceId,
  workspaces,
  activeWorkspaceId,
  onSwitchWorkspace,
  onCreateWorkspace,
  user,
  onLogout,
}: AppSidebarProps) {
  const { t } = useTranslation();
  const { isMobile } = useDevice();
  const drawer = useSidebarDrawer();
  const runtime = useChatRuntime();
  const tablistRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(RAIL_KEY) === "1",
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const effectiveCollapsed = collapsed && !isMobile;
  const resize = useSidebarResize(
    effectiveCollapsed || isMobile,
    220, // DT 同款默认宽
    WIDTH_KEY,
  );
  const category = CATEGORY_OF[view];

  const setRail = (value: boolean) => {
    setCollapsed(value);
    localStorage.setItem(RAIL_KEY, value ? "1" : "0");
  };

  const startNewChat = () => {
    drawer?.close();
    runtime.setActiveId(null);
    onNavigate("chat");
  };

  const selectConversation = (id: string) => {
    drawer?.close();
    onNavigate("chat");
    runtime.setActiveId(id);
  };

  const go = (next: AppView) => {
    drawer?.close();
    onNavigate(next);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (matchesShortcut(event, SHORTCUTS.search)) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (matchesShortcut(event, SHORTCUTS.newChat)) {
        event.preventDefault();
        startNewChat();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // tablist 键盘模型(roving tabindex):工作区 + 账户 tab 全部参与循环
  const allTabs = [...WORKSPACE_TABS, ...ACCOUNT_TABS] as SidebarCategory[];
  const viewOf = (key: SidebarCategory): AppView =>
    key === "chat"
      ? "chat"
      : key === "learning"
        ? "learning"
        : key === "resources"
          ? "resources"
          : key;
  const onTablistKeyDown = (event: React.KeyboardEvent) => {
    const index = allTabs.indexOf(category);
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = (index + 1) % allTabs.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = (index - 1 + allTabs.length) % allTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = allTabs.length - 1;
    else return;
    event.preventDefault();
    onNavigate(viewOf(allTabs[next]));
    tablistRef.current
      ?.querySelector<HTMLButtonElement>("#ly-category-" + allTabs[next])
      ?.focus();
  };

  const palette = (
    <CommandPalette
      open={paletteOpen}
      onClose={() => setPaletteOpen(false)}
      conversations={runtime.conversations}
      onNewChat={startNewChat}
      onOpenChat={() => go("chat")}
      onOpenKnowledge={() => go("knowledge")}
      onSelectConversation={selectConversation}
    />
  );

  /** 分类 tab(role=tab + 激活 pill + shelf 图标 + 标签) */
  const categoryTab = (key: SidebarCategory, vertical: boolean) => {
    const meta = TAB_META[key];
    const Icon = meta.Icon;
    const isActive = category === key;
    const label = t(meta.labelKey);
    const button = (
      <button
        id={meta.id}
        type="button"
        role="tab"
        aria-controls="category-content"
        aria-selected={isActive}
        tabIndex={isActive ? 0 : -1}
        onClick={() => go(viewOf(key))}
        className={"ly-category-tab" + (isActive ? " is-active" : "")}
      >
        {isActive && <span aria-hidden className="ly-category-pill" />}
        <Icon />
        <span>{label}</span>
      </button>
    );
    if (isActive) return button; // 展开态激活项名称已可见,tooltip 抑制
    return (
      <Tooltip key={meta.id}>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent side={vertical ? "right" : "bottom"}>
          {label}
          {key === "personalization" && " · " + t("sidebar.account_common")}
        </TooltipContent>
      </Tooltip>
    );
  };

  /** tabpanel:概览行 + 分区;外层滚动器包住整个 panel(与原版同构) */
  const categoryContent = (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 px-1.5">
      <div
        id="category-content"
        role="tabpanel"
        aria-labelledby={TAB_META[category].id}
        className="ly-category-content"
      >
        {category === "chat" ? (
          <>
            <div className="ly-overview-row">
              {/* 概览行即新对话入口:重置会话并切到 chat 视图(原页脚按钮已移除,快捷键提示在行右端) */}
              <button type="button" onClick={startNewChat}>
                <SquarePen size={16} strokeWidth={1.6} aria-hidden="true" />
                <span>{t("chat.new_conversation")}</span>
                <span className="ml-auto text-[11px] text-muted-foreground/70">
                  {shortcutLabel(SHORTCUTS.newChat)}
                </span>
              </button>
            </div>
            <section className="ly-navigation-section">
              <div className="ly-navigation-heading">
                <span>{t("sidebar.workbench")}</span>
              </div>
              <div className="flex flex-col">
                {[
                  {
                    view: "calendar" as AppView,
                    labelKey: "nav.calendar",
                    icon: CalendarDays,
                  },
                  {
                    view: "kanban" as AppView,
                    labelKey: "nav.kanban",
                    icon: Columns3,
                  },
                  {
                    view: "notes" as AppView,
                    labelKey: "resources.notes",
                    icon: PenLine,
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  const active = view === row.view;
                  return (
                    <div key={row.view}>
                      <button
                        type="button"
                        onClick={() => go(row.view)}
                        className={
                          "ly-navigation-row text-left" +
                          (active ? " is-active" : "")
                        }
                        aria-current={active ? "page" : undefined}
                      >
                        <Icon size={16} strokeWidth={1.6} />
                        <span className="min-w-0 flex-1 truncate">
                          {t(row.labelKey)}
                        </span>
                      </button>
                      <span role="tooltip" className="sr-only">
                        {t(row.labelKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
            <HistoryList
              workspaceId={workspaceId ?? ""}
              conversations={runtime.conversations}
              activeId={runtime.activeId}
              streaming={runtime.streaming}
              onSelect={selectConversation}
              onDeleted={(id) => {
                if (id === runtime.activeId) runtime.setActiveId(null);
                runtime.refresh();
              }}
              onRenamed={runtime.refresh}
            />
          </>
        ) : category === "resources" ? (
          <>
            <div className="ly-overview-row">
              <button type="button" onClick={() => go("resources")}>
                <Database size={16} strokeWidth={1.6} aria-hidden="true" />
                <span>{t("resources.all")}</span>
              </button>
            </div>
            <section className="ly-navigation-section">
              <div className="ly-navigation-heading">
                <span>{t("resources.section_dialogue")}</span>
              </div>
              <div className="flex flex-col">
                {[
                  {
                    view: "chat" as AppView,
                    labelKey: "resources.chat_history",
                    icon: MessageCircle,
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  const active = view === row.view;
                  return (
                    <div key={row.view}>
                      <button
                        type="button"
                        onClick={() => go(row.view)}
                        className={
                          "ly-navigation-row text-left" +
                          (active ? " is-active" : "")
                        }
                        aria-current={active ? "page" : undefined}
                      >
                        <Icon size={16} strokeWidth={1.6} />
                        <span className="min-w-0 flex-1 truncate">
                          {t(row.labelKey)}
                        </span>
                      </button>
                      <span role="tooltip" className="sr-only">
                        {t(row.labelKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="ly-navigation-section">
              <div className="ly-navigation-heading">
                <span>{t("resources.section_materials")}</span>
              </div>
              <div className="flex flex-col">
                {[
                  {
                    view: "notebook" as AppView,
                    labelKey: "resources.favorites",
                    icon: NotebookPen,
                  },
                  {
                    view: "notes" as AppView,
                    labelKey: "resources.notes",
                    icon: PenLine,
                  },
                  {
                    view: "study-log" as AppView,
                    labelKey: "resources.journal",
                    icon: BookOpen,
                  },
                  {
                    view: "practice" as AppView,
                    labelKey: "resources.question_bank",
                    icon: ListChecks,
                  },
                  {
                    view: "knowledge" as AppView,
                    labelKey: "resources.knowledge_center",
                    icon: Database,
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  const active = view === row.view;
                  return (
                    <div key={row.view}>
                      <button
                        type="button"
                        onClick={() => go(row.view)}
                        className={
                          "ly-navigation-row text-left" +
                          (active ? " is-active" : "")
                        }
                        aria-current={active ? "page" : undefined}
                      >
                        <Icon size={16} strokeWidth={1.6} />
                        <span className="min-w-0 flex-1 truncate">
                          {t(row.labelKey)}
                        </span>
                      </button>
                      <span role="tooltip" className="sr-only">
                        {t(row.labelKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        ) : category === "learning" ? (
          <>
            <div className="ly-overview-row">
              <button type="button" onClick={() => go("learning")}>
                <SquarePen size={16} strokeWidth={1.6} />
                <span>{t("learning.new")}</span>
              </button>
            </div>
            <div className="flex flex-col">
              <div>
                <button
                  type="button"
                  onClick={() => go("learning")}
                  className="ly-navigation-row text-left"
                >
                  <LearningShelfIcon width={16} height={16} />
                  <span className="min-w-0 flex-1 truncate">
                    {t("learning.all")}
                  </span>
                </button>
                <span role="tooltip" className="sr-only">
                  {t("learning.all")}
                </span>
              </div>
            </div>
            <section className="ly-navigation-section">
              <div className="ly-navigation-heading">
                <span>{t("learning.records")}</span>
                <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
                  0
                </span>
              </div>
            </section>
          </>
        ) : (
          <>
            <div className="ly-overview-row">
              <button type="button" onClick={() => go("personalization")}>
                <PersonalizationShelfIcon width={16} height={16} />
                <span>{t(TAB_META[category].labelKey)}</span>
              </button>
            </div>
            <section className="ly-navigation-section">
              <div className="ly-navigation-heading">
                <span>{t("personalization.section_config")}</span>
              </div>
              <div className="flex flex-col">
                {[
                  { labelKey: "personalization.skills", icon: Wrench },
                  { labelKey: "personalization.mcp", icon: Plug },
                ].map((row) => {
                  const Icon = row.icon;
                  return (
                    <div key={row.labelKey}>
                      <button
                        type="button"
                        onClick={() => go("personalization")}
                        className="ly-navigation-row text-left"
                      >
                        <Icon size={16} strokeWidth={1.6} />
                        <span className="min-w-0 flex-1 truncate">
                          {t(row.labelKey)}
                        </span>
                      </button>
                      <span role="tooltip" className="sr-only">
                        {t(row.labelKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );

  /* ---- 折叠 rail ---- */
  if (effectiveCollapsed) {
    return (
      <TooltipProvider delayDuration={150}>
        <aside
          aria-label={t("shell.navigation")}
          className="relative flex h-dvh w-[60px] shrink-0 flex-col items-center gap-1 border-r bg-muted/40 py-3 transition-[width] duration-200"
        >
          <WorkspaceMenu
            compact
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            onSwitch={onSwitchWorkspace}
            onCreate={onCreateWorkspace}
            user={user}
            onLogout={onLogout}
            onNavigate={() => drawer?.close()}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setRail(false)}
                aria-label={t("sidebar.expand")}
                className="ly-nav-icon h-9 w-9"
              >
                <ChevronsRight size={17} strokeWidth={1.6} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">{t("sidebar.expand")}</TooltipContent>
          </Tooltip>
          <div aria-hidden className="my-1 h-px w-8 bg-border" />
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("sidebar.search")}
                onClick={() => setPaletteOpen(true)}
                className="ly-nav-icon h-9 w-9"
              >
                <Search size={17} strokeWidth={1.6} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {t("sidebar.search")} ({shortcutLabel(SHORTCUTS.search)})
            </TooltipContent>
          </Tooltip>
          <div
            ref={tablistRef}
            role="tablist"
            aria-orientation="vertical"
            aria-label={t("shell.categories")}
            onKeyDown={onTablistKeyDown}
            className="ly-category-bar flex w-full flex-col items-center gap-1"
          >
            {allTabs.map((key) => {
              const meta = TAB_META[key];
              const Icon = meta.Icon;
              const isActive = category === key;
              const button = (
                <button
                  id={meta.id + "-rail"}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => go(viewOf(key))}
                  className="ly-category-tab w-10 justify-center px-0"
                >
                  {isActive && (
                    <span aria-hidden className="ly-category-pill" />
                  )}
                  <Icon />
                </button>
              );
              return (
                <Tooltip key={key + "-rail"}>
                  <TooltipTrigger asChild>{button}</TooltipTrigger>
                  <TooltipContent side="right">
                    {t(meta.labelKey)}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
          <div className="mt-auto flex flex-col items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={startNewChat}
                  aria-label={t("chat.new_conversation")}
                  className="ly-nav-icon h-9 w-9"
                >
                  <SquarePen size={17} strokeWidth={1.6} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t("chat.new_conversation")}
              </TooltipContent>
            </Tooltip>
          </div>
          {palette}
        </aside>
      </TooltipProvider>
    );
  }

  /* ---- 展开态 ---- */
  return (
    <TooltipProvider delayDuration={150}>
      <aside
        aria-label={t("shell.navigation")}
        style={{ "--sidebar-width": resize.width + "px" } as CSSProperties}
        className="ly-sidebar-cq relative flex h-dvh w-[var(--sidebar-width)] max-w-[45vw] min-w-[220px] shrink-0 flex-col border-r bg-muted/40 max-md:w-[220px] max-md:max-w-[85vw]"
      >
        <div className="flex h-[52px] shrink-0 items-center gap-1 px-2">
          <WorkspaceMenu
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            onSwitch={onSwitchWorkspace}
            onCreate={onCreateWorkspace}
            user={user}
            onLogout={onLogout}
            onNavigate={() => drawer?.close()}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("sidebar.search")}
                aria-haspopup="dialog"
                onClick={() => setPaletteOpen(true)}
                className="ly-nav-icon ly-sidebar-search h-8 w-8 shrink-0"
              >
                <Search size={16} strokeWidth={1.7} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {t("sidebar.search")} ({shortcutLabel(SHORTCUTS.search)})
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setRail(true)}
                aria-label={t("sidebar.collapse")}
                className="ly-nav-icon hidden h-8 w-8 shrink-0 md:inline-flex"
              >
                <ChevronsLeft size={17} strokeWidth={1.6} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {t("sidebar.collapse")}
            </TooltipContent>
          </Tooltip>
        </div>

        {/* ly-category-bar:工作区 tabs + 分隔线 + 账户 tabs(DT 同形横排:激活项显标签,账户组收纳推右) */}
        <div
          ref={tablistRef}
          role="tablist"
          aria-orientation="horizontal"
          aria-label={t("shell.categories")}
          onKeyDown={onTablistKeyDown}
          className="ly-category-bar ly-category-strip shrink-0"
        >
          {WORKSPACE_TABS.map((key) => categoryTab(key, false))}
          <span aria-hidden className="ly-category-divider" />
          <div
            className={
              "ly-account-tabs" +
              (category === "personalization" ? "" : " is-tucked")
            }
          >
            {ACCOUNT_TABS.map((key) => categoryTab(key, false))}
          </div>
        </div>

        {/* 面板滚动器直接作为 aside 的弹性子项(ly-category-content 在其内) */}
        {categoryContent}

        {!isMobile && (
          <div
            role="separator"
            aria-label={t("sidebar.resize")}
            aria-orientation="vertical"
            aria-valuemin={resize.min}
            aria-valuemax={resize.max}
            aria-valuenow={resize.width}
            tabIndex={0}
            {...resize.handleProps}
            className="group/resize absolute inset-y-0 -right-1 z-30 w-2 touch-none cursor-col-resize outline-none"
          >
            <div
              className={
                "mx-auto h-full w-0.5 transition-colors group-hover/resize:bg-ring group-focus-visible/resize:bg-ring " +
                (resize.resizing ? "bg-ring" : "bg-transparent")
              }
            />
          </div>
        )}
        {palette}
      </aside>
    </TooltipProvider>
  );
}
