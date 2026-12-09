/** Port of DeepTutor's CommandPalette (Cmd/Ctrl+K): an input over grouped
 *  sections (Jump to / Conversations), substring filtering, arrow-key
 *  selection with pointermove handoff, enter runs after close. */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ClipboardList, Database, History, MessageSquare, Search, SquarePen } from "lucide-react";
import type { ConversationInfo } from "../../contracts";
import { PATH_OF } from "../../lib/views";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  conversations: ConversationInfo[] | null;
  onNewChat: () => void;
  onOpenChat: () => void;
  onOpenKnowledge: () => void;
  onSelectConversation: (id: string) => void;
}

interface Row {
  key: string;
  label: string;
  hint?: string;
  icon: "new" | "chat" | "knowledge" | "practice" | "history" | "conversation";
  run: () => void;
}

interface Group {
  id: string;
  labelKey: string;
  rows: Row[];
}

export default function CommandPalette({
  open,
  onClose,
  conversations,
  onNewChat,
  onOpenChat,
  onOpenKnowledge,
  onSelectConversation,
}: CommandPaletteProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);

  const groups = useMemo<Group[]>(() => {
    const needle = query.trim().toLowerCase();
    const hit = (value: string) => value.toLowerCase().includes(needle);
    const actions = (
      [
        { key: "new", label: t("palette.new_chat"), icon: "new", run: onNewChat },
        { key: "open-chat", label: t("palette.open_chat"), icon: "chat", run: onOpenChat },
        { key: "open-kb", label: t("palette.open_knowledge"), icon: "knowledge", run: onOpenKnowledge },
        // 题库跳转:palette 不经 sidebar 传参,直接走路由(AppSidebar 无需加 prop)
        { key: "open-practice", label: t("palette.open_practice"), icon: "practice", run: () => navigate(PATH_OF.practice) },
        { key: "open-chat-history", label: t("palette.open_chat_history"), icon: "history", run: () => navigate(PATH_OF["chat-history"]) },
      ] as Row[]
    ).filter((row) => !needle || hit(row.label));
    const conversationRows: Row[] = (conversations ?? [])
      .filter((row) => !needle || hit(row.title ?? ""))
      .slice(0, 8)
      .map((row) => ({
        key: "c-" + row.id,
        label: row.title ?? new Date(row.created_at).toLocaleString(),
        hint: new Date(row.created_at).toLocaleString(),
        icon: "conversation",
        run: () => onSelectConversation(row.id),
      }));
    return (
      [
        { id: "jump", labelKey: "palette.group_jump", rows: actions },
        { id: "conversations", labelKey: "palette.group_conversations", rows: conversationRows },
      ] as Group[]
    ).filter((group) => group.rows.length > 0);
  }, [query, conversations, t, onNewChat, onOpenChat, onOpenKnowledge, onSelectConversation, navigate]);

  const flat = useMemo(() => groups.flatMap((group) => group.rows), [groups]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
    }
  }, [open]);

  useEffect(() => {
    setCursor((value) => (flat.length === 0 ? 0 : Math.min(value, flat.length - 1)));
  }, [flat.length]);

  if (!open) return null;

  const runAt = (index: number) => {
    const row = flat[index];
    if (!row) return;
    onClose();
    row.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor((value) => (flat.length === 0 ? 0 : (value + 1) % flat.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((value) => (flat.length === 0 ? 0 : (value - 1 + flat.length) % flat.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      runAt(cursor);
    }
  };

  const iconFor = (icon: Row["icon"]) => {
    if (icon === "new") return <SquarePen size={15} strokeWidth={1.7} />;
    if (icon === "chat") return <MessageSquare size={15} strokeWidth={1.7} />;
    if (icon === "knowledge") return <Database size={15} strokeWidth={1.7} />;
    if (icon === "practice") return <ClipboardList size={15} strokeWidth={1.7} />;
    if (icon === "history") return <History size={15} strokeWidth={1.7} />;
    return <MessageSquare size={15} strokeWidth={1.7} className="opacity-70" />;
  };

  let flatIndex = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="w-full max-w-lg overflow-hidden rounded-xl border bg-background shadow-lg"
      >
        <div className="flex items-center gap-2 border-b px-3">
          <Search size={16} className="shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            placeholder={t("palette.placeholder")}
            className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {flat.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">{t("palette.empty")}</div>
          ) : (
            groups.map((group) => (
              <div key={group.id} role="group" aria-label={t(group.labelKey)}>
                <div className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {t(group.labelKey)}
                </div>
                {group.rows.map((row) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      role="option"
                      aria-selected={index === cursor}
                      onPointerMove={() => setCursor(index)}
                      onClick={() => runAt(index)}
                      className={
                        "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm " +
                        (index === cursor ? "bg-muted" : "")
                      }
                    >
                      {iconFor(row.icon)}
                      <span className="min-w-0 flex-1 truncate">{row.label}</span>
                      {row.hint ? (
                        <span className="shrink-0 text-xs text-muted-foreground">{row.hint}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="flex items-center gap-3 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
          <span>↑↓ {t("palette.navigate")}</span>
          <span>↵ {t("palette.open")}</span>
          <span>Esc {t("palette.close")}</span>
        </div>
      </div>
    </div>
  );
}