/** Port of DeepTutor's WorkspaceMenu: the sidebar's header - which workspace
 *  this is (letter-tile glyph, tinted by name hash), opening onto the
 *  workspace list, a quiet create row, and the account-level rows that used
 *  to sit in a footer. Compact variant = the collapsed rail's mark alone. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Languages, Library, LogOut, Plus, Settings2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AuthUser, WorkspaceInfo } from "../../contracts";

const GLYPH_TINTS = [
  "#e3655b",
  "#d9822b",
  "#c9a227",
  "#4f9d69",
  "#3d8fb8",
  "#6c6fd1",
  "#a35fc0",
  "#c25b8a",
];

/** A stable letter tile for a workspace; the default one wears the brand mark. */
export function WorkspaceGlyph({ name, general, size = 22 }: { name: string; general: boolean; size?: number }) {
  if (general)
    return (
      <span
        aria-hidden
        className="flex items-center justify-center rounded-md bg-primary/12 text-primary"
        style={{ width: size, height: size }}
      >
        <Library size={size * 0.58} strokeWidth={1.8} />
      </span>
    );
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return (
    <span
      aria-hidden
      className="flex items-center justify-center rounded-md font-semibold text-white"
      style={{
        width: size,
        height: size,
        background: GLYPH_TINTS[Math.abs(hash) % GLYPH_TINTS.length],
        fontSize: size * 0.5,
      }}
    >
      {[...name.trim()][0]?.toUpperCase() ?? "·"}
    </span>
  );
}

interface WorkspaceMenuProps {
  workspaces: WorkspaceInfo[];
  activeWorkspaceId: string | null;
  onSwitch: (id: string) => void;
  onCreate: (name: string) => Promise<WorkspaceInfo>;
  user: AuthUser;
  onLogout: () => void;
  /** Collapsed rail form: the workspace mark alone, opening beside it. */
  compact?: boolean;
  /** Called after any menu action that should also close the mobile drawer. */
  onNavigate?: () => void;
}

export default function WorkspaceMenu({
  workspaces,
  activeWorkspaceId,
  onSwitch,
  onCreate,
  user,
  onLogout,
  compact = false,
  onNavigate,
}: WorkspaceMenuProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = workspaces.find((w) => w.id === activeWorkspaceId);
  const currentName = active?.name ?? "Lore";
  const isGeneral = !active?.id || Boolean(active?.is_default);

  const close = () => {
    setOpen(false);
    onNavigate?.();
  };

  const toggleLang = () => {
    const next = i18n.language === "zh-CN" ? "en" : "zh-CN";
    void i18n.changeLanguage(next);
    localStorage.setItem("lore-lang", next);
  };

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ws = await onCreate(trimmed);
      onSwitch(ws.id);
      setCreateOpen(false);
      setName("");
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={compact ? "flex justify-center" : "min-w-0 flex-1"}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {compact ? (
            <button
              type="button"
              aria-label={currentName}
              className="ly-workspace-trigger flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-muted/55"
            >
              <WorkspaceGlyph name={currentName} general={isGeneral} />
            </button>
          ) : (
            <button
              type="button"
              className="ly-workspace-trigger flex w-full min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-muted/55"
            >
              <WorkspaceGlyph name={currentName} general={isGeneral} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{currentName}</span>
              <ChevronDown size={14} strokeWidth={1.8} className="shrink-0 opacity-60" />
            </button>
          )}
        </PopoverTrigger>
        <PopoverContent align="start" side="bottom" sideOffset={6} className="w-64 p-1.5">
          <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{t("workspace.switch")}</div>
          <div className="max-h-56 overflow-y-auto">
            {workspaces.map((w) => {
              const general = Boolean(w.is_default);
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    onSwitch(w.id);
                    close();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/55"
                >
                  <WorkspaceGlyph name={w.name} general={general} size={20} />
                  <span className="min-w-0 flex-1 truncate text-left">{w.name}</span>
                  {w.id === activeWorkspaceId && <Check size={15} strokeWidth={2} className="shrink-0" />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="mt-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
          >
            <Plus size={16} strokeWidth={1.6} />
            <span>{t("workspace.new")}</span>
          </button>
          <div className="my-1.5 h-px bg-border" />
          <div className="px-2 py-1 text-xs text-muted-foreground">{user.username}</div>
          <button
            type="button"
            onClick={toggleLang}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/55"
          >
            <Languages size={16} strokeWidth={1.6} />
            <span>{i18n.language === "zh-CN" ? "English" : "中文"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onLogout();
              close();
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/55"
          >
            <LogOut size={16} strokeWidth={1.6} />
            <span>{t("auth.logout")}</span>
          </button>
          <div className="my-1.5 h-px bg-border" />
          <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted-foreground">
            <span>Lore</span>
            <span className="inline-flex items-center gap-1">
              <Settings2 size={12} strokeWidth={1.6} />
              v0.1
            </span>
          </div>
        </PopoverContent>
      </Popover>

      <Dialog
        open={createOpen}
        onOpenChange={(next) => {
          setCreateOpen(next);
          if (!next) {
            setName("");
            setError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("workspace.new")}</DialogTitle>
            <DialogDescription>{t("workspace.create_desc")}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreate();
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="workspace-name">{t("workspace.name")}</Label>
              <Input
                id="workspace-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("workspace.name_placeholder")}
                autoFocus
              />
            </div>
            {error && (
              <div role="alert" className="text-sm text-destructive">
                {error}
              </div>
            )}
            <DialogFooter>
              <Button type="submit" disabled={!name.trim() || busy}>
                {t("workspace.create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}