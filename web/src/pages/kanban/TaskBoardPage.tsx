/** Task board, laid out 1:1 on the reference KanbanBoard: page header with
 *  the working-count meta badge, the card-style add form (focus ring),
 *  board-grid columns (secondary/65, colored dot + 13px title + 11px hint +
 *  tabular count) and draggable task cards (border/75 card, hover shadow,
 *  45% opacity while dragged). Local persistence per workspace; the server
 *  swap only changes the storage seam. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CircleCheck, CircleDashed, CircleDot, Columns3, Plus, Trash2 } from "lucide-react";
import { FeaturePage, PageHeader, pageGridClass } from "@/components/layout/feature-page";

type Column = "todo" | "doing" | "done";

interface Task {
  id: string;
  title: string;
  status: Column;
  createdAt: number;
}

const COLUMNS: { id: Column; titleKey: string; hintKey: string; icon: typeof CircleDashed; dot: string }[] = [
  { id: "todo", titleKey: "kanban.column_todo", hintKey: "kanban.todo_hint", icon: CircleDashed, dot: "#c9a227" },
  { id: "doing", titleKey: "kanban.column_doing", hintKey: "kanban.doing_hint", icon: CircleDot, dot: "#3d8fb8" },
  { id: "done", titleKey: "kanban.column_done", hintKey: "kanban.done_hint", icon: CircleCheck, dot: "#4f9d69" },
];

export default function TaskBoardPage({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation();
  const storageKey = "lore-kanban-" + workspaceId;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [draft, setDraft] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<Column | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setTasks(raw ? (JSON.parse(raw) as Task[]) : []);
    } catch {
      setTasks([]);
    }
  }, [storageKey]);

  const persist = (next: Task[]) => {
    setTasks(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };

  const add = () => {
    const title = draft.trim();
    if (!title) return;
    persist([
      { id: "task-" + Date.now(), title, status: "todo", createdAt: Date.now() },
      ...tasks,
    ]);
    setDraft("");
  };

  const moveTo = (id: string, status: Column) =>
    persist(tasks.map((task) => (task.id === id ? { ...task, status } : task)));

  const remove = (id: string) => persist(tasks.filter((task) => task.id !== id));

  const count = (column: Column) => tasks.filter((task) => task.status === column).length;
  const doingCount = count("doing");

  return (
    <FeaturePage>
      <PageHeader
        icon={Columns3}
        title={t("kanban.title")}
        description={t("kanban.description")}
        meta={
          <span className="rounded-md bg-muted/65 px-2 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
            {doingCount} {t("kanban.working")}
          </span>
        }
      />

      {/* 卡片式添加表单(focus ring 同参考页) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="mb-6 flex items-center gap-2 rounded-xl border border-border/80 bg-card p-1.5 transition-[border-color,box-shadow] focus-within:border-primary/40 focus-within:ring-[3px] focus-within:ring-primary/5"
      >
        <input
          aria-label={t("kanban.new_task")}
          maxLength={160}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("kanban.placeholder")}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground/75"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[13px] font-medium text-primary-foreground transition-colors hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-60"
        >
          <Plus size={15} strokeWidth={1.8} /> {t("kanban.add")}
        </button>
      </form>

      <div aria-busy={false} className={pageGridClass("board")}>
        {COLUMNS.map((column) => {
          const columnTasks = tasks.filter((task) => task.status === column.id);
          return (
            <section
              key={column.id}
              aria-label={t(column.titleKey)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragged) setDropTarget(column.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged) moveTo(dragged, column.id);
                setDragged(null);
                setDropTarget(null);
              }}
              className={
                "min-h-[12rem] rounded-2xl border p-3 transition-colors sm:p-3.5 lg:min-h-[16rem] " +
                (dropTarget === column.id
                  ? "border-primary/35 bg-primary/5 ring-2 ring-primary/10"
                  : "border-border/45 bg-secondary/65")
              }
            >
              <div className="mb-3 flex items-center justify-between px-1 py-1.5">
                <div className="flex items-start gap-2.5">
                  <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: column.dot }} />
                  <div>
                    <h2 className="text-[13px] font-semibold leading-5">{t(column.titleKey)}</h2>
                    <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{t(column.hintKey)}</p>
                  </div>
                </div>
                <span className="self-start px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                  {columnTasks.length}
                </span>
              </div>
              <div className="space-y-2.5">
                {columnTasks.length === 0 && (
                  <div className="rounded-lg border border-dashed px-2 py-4 text-center text-[11px] text-muted-foreground">
                    {t("kanban.empty")}
                  </div>
                )}
                {columnTasks.map((task) => (
                  <article
                    key={task.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", task.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragged(task.id);
                    }}
                    onDragEnd={() => {
                      setDragged(null);
                      setDropTarget(null);
                    }}
                    className={
                      "group/kanban-card rounded-xl border border-border/75 bg-card px-3.5 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.025)] transition-[border-color,box-shadow,opacity] hover:border-border hover:shadow-[0_2px_8px_rgba(0,0,0,0.045)] " +
                      (dragged === task.id ? "opacity-45" : "")
                    }
                  >
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 break-words text-[13px] leading-snug">{task.title}</span>
                      <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/kanban-card:opacity-100 focus-within:opacity-100">
                        <button
                          type="button"
                          aria-label={t("sidebar.delete")}
                          onClick={() => remove(task.id)}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 size={13} />
                        </button>
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <p className="mt-5 text-[11px] text-muted-foreground">{t("kanban.hint")}</p>
    </FeaturePage>
  );
}