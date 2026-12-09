/** Port of DeepTutor's AppShell: desktop = sidebar and content as flex
 *  siblings; mobile (<768px) = sidebar as an overlay drawer behind a scrim,
 *  with a compact top bar owning the toggle. h-dvh so the composer is not
 *  pushed under iOS Safari's retracted address bar. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PageChromeProvider } from "./page-chrome";
import { useDevice } from "@/hooks/use-device";

const SidebarDrawerContext = createContext<{ close: () => void } | null>(null);

/** Lets the sidebar dismiss the drawer after a nav click. Null on desktop.
 *  (DeepTutor: useSidebarDrawer) */
export function useSidebarDrawer() {
  return useContext(SidebarDrawerContext);
}

interface AppShellProps {
  sidebar: ReactNode;
  pageBar?: ReactNode;
  children: ReactNode;
}

export default function AppShell({ sidebar, pageBar, children }: AppShellProps) {
  const { t } = useTranslation();
  const { isMobile } = useDevice();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const close = useCallback(() => setDrawerOpen(false), []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    <SidebarDrawerContext.Provider value={{ close }}>
      <div data-desktop-shell className="flex h-dvh overflow-hidden">
        {drawerOpen ? (
          <div onClick={close} aria-hidden className="fixed inset-0 z-40 bg-black/40 md:hidden" />
        ) : null}

        <div
          data-desktop-sidebar
          inert={isMobile && !drawerOpen ? true : undefined}
          className={
            "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:shadow-xl max-md:transition-transform max-md:duration-200 max-md:ease-out " +
            (drawerOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full")
          }
        >
          {sidebar}
        </div>

        <main
          data-desktop-main
          className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background"
        >
          <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2 md:hidden">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t("shell.open_navigation")}
              aria-expanded={drawerOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
            >
              <Menu size={18} strokeWidth={1.7} />
            </button>
            <span className="flex items-center gap-1.5">
              <span className="text-base font-semibold tracking-wide">Lore</span>
            </span>
          </div>

          <PageChromeProvider>
            {pageBar}
            <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
          </PageChromeProvider>
        </main>
      </div>
    </SidebarDrawerContext.Provider>
  );
}