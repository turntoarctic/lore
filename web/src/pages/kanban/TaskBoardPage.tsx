/** Task board on the backend, laid out 1:1 on the reference KanbanBoard:
 *  page header with the working-count badge and the archive toggle, due-date
 *  filter row, card-style add form, board-grid columns (colored dot + hint +
 *  tabular count) with hover move/archive actions and drag-across-column
 *  (optimistic PATCH status+position, rollback on failure), and a click-to-
 *  edit popover (title/note/due date/color swatches, inline delete confirm).
 *  Legacy localStorage boards migrate into the server once, then the key is
 *  dropped. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Columns3,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type { TaskInfo, TaskStatus, TaskUpdate } from "../../contracts";
import { FeaturePage, PageHeader, pageGridClass } from "@/components/layout/feature-page";
import { createTask, deleteTask, listTasks, updateTask } from "./api";

type DueFilter = "all" | "today" | "week";

const COLUMNS: {
  id: TaskStatus;
  titleKey: string;
  hintKey: string;
  icon: typeof CircleDashed;
  dot: string;
}[] = [
  { id: "todo", titleKey: "kanban.column_todo", hintKey: "kanban.todo_hint", icon: CircleDashed, dot: "#c9a227" },
  { id: "doing", titleKey: "kanban.column_doing", hintKey: "kanban.doing_hint", icon: CircleDot, dot: "#3d8fb8" },
  { id: "done", titleKey: "kanban.column_done", hintKey: "kanban.done_hint", icon: CircleCheck, dot: "#4f9d69" },
];

// 色板取自参考 TaskColorPicker
const SWATCHES = [
  "#2563eb",
  "#4f46e5",
  "#8b5cf6",
  "#db2777",
  "#e11d48",
  "#ea580c",
  "#0284c7",
  "#0d9488",
  "#15803d",
  "#65a30d",
  "#a16207",
  "#64748b",
];

const STATUS_RANK: Record<TaskStatus, number> = { todo: 0, doing: 1, done: 2 };

// 与后端 list_tasks 排序一致:列序 → position → created_at
const sortTasks = (list: TaskInfo[]) =>
  [...list].sort(
    (a, b) =>
      (STATUS_RANK[a.status as TaskStatus] ?? 0) - (STATUS_RANK[b.status as TaskStatus] ?? 0) ||
      a.position - b.position ||
      a.created_at.localeCompare(b.created_at),
  );

// due_date 是 "YYYY-MM-DD" 字符串,按本地时区的当天比较(字典序即可比大小)
const dayKey = (date: Date) =>
  date.getFullYear() +
  "-" +
  String(date.getMonth() + 1).padStart(2, "0") +
  "-" +
  String(date.getDate()).padStart(2, "0");

// 周一起始(对齐参考页 startOfWeek(_, 1))
const startOfWeek = (date: Date) => {
  const d = new Date(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
};

export default function TaskBoardPage({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation();
  const [tasks, setTasks] = useState<TaskInfo[] | null>(null); // null = 首次加载
  const [archivedTasks, setArchivedTasks] = useState<TaskInfo[] | null>(null);
  const [draft, setDraft] = useState("");
  const [dateFilter, setDateFilter] = useState<DueFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<TaskStatus | null>(null);
  // 编辑 popover 草稿(点卡片打开)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editDue, setEditDue] = useState("");
  const [editColor, setEditColor] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const pending = useRef(false);

  const load = useCallback(async () => {
    const [active, archived] = await Promise.all([
      listTasks(workspaceId),
      listTasks(workspaceId, true),
    ]);
    // 一次性迁移:服务端为空且本机旧键有数据时按原顺序导入,然后清键(有数据则仅清键)。
    // 取到即同步删键(StrictMode 会并发跑两次 effect,删键必须先于任何 POST/await 才不重复导入)
    const storageKey = "lore-kanban-" + workspaceId;
    const raw = localStorage.getItem(storageKey);
    if (raw) localStorage.removeItem(storageKey);
    let migrated = active;
    if (raw && active.length === 0) {
      try {
        for (const card of JSON.parse(raw) as { title?: unknown; status?: unknown }[]) {
          if (typeof card?.title !== "string" || !card.title.trim()) continue;
          const created = await createTask(workspaceId, {
            title: card.title.slice(0, 256),
            status: card.status === "doing" || card.status === "done" ? card.status : "todo",
            note: null,
            due_date: null,
            color: null,
          });
          migrated = sortTasks([...migrated, created]);
        }
      } catch {
        // 旧数据损坏或导入中断:已入库的部分照常展示,键已被消费不会重导
      }
    }
    setTasks(sortTasks(migrated));
    setArchivedTasks(sortTasks(archived));
  }, [workspaceId]);

  const runLoad = useCallback(async () => {
    setTasks(null);
    setArchivedTasks(null);
    setError("");
    setEditingId(null);
    setShowArchived(false);
    setDateFilter("all");
    try {
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [load]);

  useEffect(() => {
    void runLoad();
  }, [runLoad]);

  const run = useCallback(async (op: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await op();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);

  // 服务端返回的任务归位到两个列表(排序后写回)
  const replaceTask = (next: TaskInfo) => {
    setTasks((prev) =>
      sortTasks([...(prev ?? []).filter((task) => task.id !== next.id), ...(next.archived ? [] : [next])]),
    );
    setArchivedTasks((prev) =>
      sortTasks([...(prev ?? []).filter((task) => task.id !== next.id), ...(next.archived ? [next] : [])]),
    );
  };

  const removeTask = (id: string) => {
    setTasks((prev) => (prev ?? []).filter((task) => task.id !== id));
    setArchivedTasks((prev) => (prev ?? []).filter((task) => task.id !== id));
  };

  const add = () =>
    void run(async () => {
      const title = draft.trim();
      if (!title) return;
      const created = await createTask(workspaceId, {
        title,
        status: "todo",
        note: null,
        due_date: null,
        color: null,
      });
      setDraft("");
      setShowArchived(false);
      replaceTask(created);
    });

  // 拖拽/箭头跨列:乐观 PATCH {status, position}(置底),失败回滚;
  // 与其余变更共用 pending 闸(pending 中直接忽略,防止并发拖拽互相回滚)
  const moveTo = (id: string, status: TaskStatus) => {
    if (pending.current || showArchived || !tasks) return;
    const snapshot = tasks;
    const column = snapshot.filter((task) => task.status === status && task.id !== id);
    const position = column.length ? Math.max(...column.map((task) => task.position)) + 1 : 0;
    setTasks(sortTasks(snapshot.map((task) => (task.id === id ? { ...task, status, position } : task))));
    void run(async () => {
      try {
        replaceTask(await updateTask(workspaceId, id, { status, position }));
      } catch (e) {
        setTasks(snapshot);
        throw e;
      }
    });
  };

  const openEdit = (task: TaskInfo) => {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditNote(task.note ?? "");
    setEditDue(task.due_date ?? "");
    setEditColor(task.color);
    setConfirmingDelete(false);
  };

  const closeEdit = () => {
    setEditingId(null);
    setConfirmingDelete(false);
  };

  // 保存只发改动过的字段(title 非空才发;note/due_date/color 空值发 null 清空)
  const saveEdit = (task: TaskInfo) =>
    void run(async () => {
      const title = editTitle.trim();
      if (!title) return;
      const patch: TaskUpdate = {};
      if (title !== task.title) patch.title = title;
      if (editNote !== (task.note ?? "")) patch.note = editNote === "" ? null : editNote;
      if (editDue !== (task.due_date ?? "")) patch.due_date = editDue === "" ? null : editDue;
      if (editColor !== task.color) patch.color = editColor;
      if (Object.keys(patch).length > 0) replaceTask(await updateTask(workspaceId, task.id, patch));
      closeEdit();
    });

  const setArchived = (task: TaskInfo, archived: boolean) =>
    void run(async () => replaceTask(await updateTask(workspaceId, task.id, { archived })));

  const destroy = (task: TaskInfo) =>
    void run(async () => {
      await deleteTask(workspaceId, task.id);
      removeTask(task.id);
      closeEdit();
    });

  const today = dayKey(new Date());
  const weekStart = dayKey(startOfWeek(new Date()));
  const weekEnd = dayKey(new Date(startOfWeek(new Date()).getTime() + 7 * 24 * 3600 * 1000));
  const source = showArchived ? archivedTasks : tasks;
  const visible = source?.filter((task) =>
    dateFilter === "all" ||
    (task.due_date !== null &&
      (dateFilter === "today"
        ? task.due_date === today
        : task.due_date >= weekStart && task.due_date < weekEnd)),
  ) ?? [];
  const doingCount = (tasks ?? []).filter((task) => task.status === "doing").length;
  const loaded = tasks !== null && archivedTasks !== null;

  return (
    <FeaturePage>
      <PageHeader
        icon={Columns3}
        title={t("kanban.title")}
        description={t("kanban.description")}
        meta={
          tasks ? (
            <span className="rounded-md bg-muted/65 px-2 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
              {doingCount} {t("kanban.working")}
            </span>
          ) : undefined
        }
        action={
          <button
            type="button"
            aria-pressed={showArchived}
            disabled={busy || !loaded}
            onClick={() => {
              setShowArchived((value) => !value);
              closeEdit();
            }}
            className={
              "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-40 " +
              (showArchived
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")
            }
          >
            <Archive size={15} strokeWidth={1.7} />
            {t(showArchived ? "kanban.show_active" : "kanban.archived")}
          </button>
        }
      />

      {/* 到期日过滤器(本地时区按天比较) */}
      <div className="mb-3 flex items-center text-xs">
        <select
          aria-label={t("kanban.filter_label")}
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value as DueFilter)}
          className="bg-transparent"
        >
          <option value="all">{t("kanban.filter_all")}</option>
          <option value="today">{t("kanban.filter_today")}</option>
          <option value="week">{t("kanban.filter_week")}</option>
        </select>
      </div>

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
          disabled={busy || !loaded}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("kanban.placeholder")}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground/75"
        />
        <button
          type="submit"
          disabled={busy || !loaded || !draft.trim()}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[13px] font-medium text-primary-foreground transition-colors hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-60"
        >
          <Plus size={15} strokeWidth={1.8} /> {t("kanban.add")}
        </button>
      </form>

      {error && (
        <p role="alert" className="mb-5 rounded-xl bg-secondary p-3 text-sm text-destructive">
          {error}
          {!loaded && (
            <button type="button" className="ml-3 underline" onClick={() => void runLoad()}>
              {t("kanban.retry")}
            </button>
          )}
        </p>
      )}

      {!loaded ? (
        <div aria-busy="true" className={pageGridClass("board")}>
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl bg-muted/40" />
          ))}
        </div>
      ) : (
        <div aria-busy={busy} className={pageGridClass("board")}>
          {COLUMNS.map((column, columnIndex) => {
            const columnTasks = visible.filter((task) => task.status === column.id);
            return (
              <section
                key={column.id}
                aria-label={t(column.titleKey)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragged && !showArchived) setDropTarget(column.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragged && !showArchived) moveTo(dragged, column.id);
                  setDragged(null);
                  setDropTarget(null);
                }}
                className={
                  "min-h-[12rem] rounded-2xl border p-3 transition-colors sm:p-3.5 lg:min-h-[24rem] " +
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
                    <div className="flex min-h-28 flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border/65 px-4 py-6 text-center">
                      <column.icon aria-hidden size={20} strokeWidth={1.3} className="text-muted-foreground/40" />
                      <p className="text-[11px] text-muted-foreground">
                        {t(showArchived ? "kanban.empty_archive" : "kanban.empty")}
                      </p>
                    </div>
                  )}
                  {columnTasks.map((task) => (
                    <article
                      key={task.id}
                      draggable={!busy && !showArchived && editingId !== task.id}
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
                        "group/kanban-card relative rounded-xl border border-border/75 bg-card px-3.5 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.025)] transition-[border-color,box-shadow,opacity] hover:border-border hover:shadow-[0_2px_8px_rgba(0,0,0,0.045)] " +
                        (dragged === task.id ? "opacity-45" : "")
                      }
                    >
                      <button
                        type="button"
                        aria-label={task.title}
                        disabled={busy}
                        onClick={() => openEdit(task)}
                        className="block w-full text-left"
                      >
                        <span className="flex items-start gap-1.5">
                          {task.color && (
                            <span
                              aria-hidden
                              className="mt-[7px] h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: task.color }}
                            />
                          )}
                          <strong className="min-w-0 flex-1 break-words text-[13px] font-medium leading-6">
                            {task.title}
                          </strong>
                        </span>
                        {task.due_date && (
                          <span
                            className={
                              "mt-1 inline-block text-[11px] " +
                              (task.status !== "done" && task.due_date < today
                                ? "text-destructive"
                                : task.due_date === today
                                  ? "text-primary"
                                  : "text-muted-foreground")
                            }
                          >
                            {t("kanban.due", { date: task.due_date })}
                          </span>
                        )}
                        {task.note && (
                          <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                            {task.note}
                          </p>
                        )}
                      </button>
                      {/* hover 行内操作:跨列箭头 + 归档/恢复(归档视图只显示恢复) */}
                      <div className="pointer-events-none absolute -right-0.5 -top-0.5 flex items-center gap-0.5 rounded-r-md bg-gradient-to-l from-popover from-80% to-transparent pl-4 opacity-0 transition-opacity duration-150 group-hover/kanban-card:pointer-events-auto group-hover/kanban-card:opacity-100 group-has-[:focus-visible]/kanban-card:pointer-events-auto group-has-[:focus-visible]/kanban-card:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
                        {!showArchived && columnIndex > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`${task.title}: ${t("kanban.move_back")}`}
                            onClick={() => moveTo(task.id, COLUMNS[columnIndex - 1].id)}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent"
                          >
                            <ArrowLeft size={16} />
                          </button>
                        )}
                        {!showArchived && columnIndex < COLUMNS.length - 1 && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`${task.title}: ${t("kanban.move_forward")}`}
                            onClick={() => moveTo(task.id, COLUMNS[columnIndex + 1].id)}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent"
                          >
                            <ArrowRight size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`${task.title}: ${t(task.archived ? "kanban.restore" : "kanban.archive")}`}
                          onClick={() => setArchived(task, !task.archived)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent"
                        >
                          {task.archived ? <RotateCcw size={15} /> : <Archive size={15} />}
                        </button>
                      </div>
                      {/* 编辑 popover(遮罩点击关闭) */}
                      {editingId === task.id && (
                        <>
                          <div aria-hidden className="fixed inset-0 z-40" onClick={closeEdit} />
                          <form
                            role="dialog"
                            aria-label={t("kanban.edit")}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") closeEdit();
                            }}
                            onSubmit={(e) => {
                              e.preventDefault();
                              saveEdit(task);
                            }}
                            className={
                              "absolute top-full z-50 mt-2 w-[min(320px,calc(100vw-72px))] rounded-2xl border border-border/70 bg-popover p-4 text-foreground shadow-lg " +
                              (columnIndex === 0 ? "left-0" : "right-0")
                            }
                          >
                            <input
                              autoFocus
                              aria-label={t("kanban.task_title")}
                              maxLength={160}
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-[13px] font-medium focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10"
                            />
                            <textarea
                              aria-label={t("kanban.task_note")}
                              placeholder={t("kanban.note_placeholder")}
                              rows={3}
                              maxLength={2000}
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              className="mt-2 w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs leading-5 focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10"
                            />
                            <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                              {t("kanban.due_date")}
                              <input
                                type="date"
                                aria-label={t("kanban.due_date")}
                                value={editDue}
                                onChange={(e) => setEditDue(e.target.value)}
                                className="rounded border border-border bg-background px-2 py-1"
                              />
                            </label>
                            <div role="group" aria-label={t("kanban.color")} className="mt-3 grid grid-cols-7 gap-1.5">
                              <button
                                type="button"
                                aria-label={t("kanban.color_none")}
                                aria-pressed={editColor === null}
                                disabled={busy}
                                onClick={() => setEditColor(null)}
                                className={
                                  "flex h-7 w-7 items-center justify-center rounded-full border border-dashed text-muted-foreground transition-transform hover:scale-110 " +
                                  (editColor === null ? "border-foreground/70 bg-muted" : "border-border")
                                }
                              >
                                <X size={12} />
                              </button>
                              {SWATCHES.map((color) => (
                                <button
                                  key={color}
                                  type="button"
                                  aria-label={`${t("kanban.color")}: ${color}`}
                                  aria-pressed={editColor === color}
                                  disabled={busy}
                                  onClick={() => setEditColor(color)}
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-white transition-transform hover:scale-110"
                                  style={{ backgroundColor: color }}
                                >
                                  {editColor === color && <Check size={13} strokeWidth={2.3} />}
                                </button>
                              ))}
                            </div>
                            <div className="mt-3 flex items-center gap-2">
                              <button
                                type="submit"
                                disabled={busy || !editTitle.trim()}
                                className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40"
                              >
                                <Check size={14} /> {t("kanban.save")}
                              </button>
                              <button
                                type="button"
                                onClick={closeEdit}
                                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground"
                              >
                                <X size={14} /> {t("kanban.cancel")}
                              </button>
                              {/* 行内删除确认(KnowledgePage 原位确认组) */}
                              {confirmingDelete ? (
                                <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
                                  {t("kanban.delete_confirm")}
                                  <button
                                    type="button"
                                    aria-label={t("kanban.delete")}
                                    disabled={busy}
                                    onClick={() => destroy(task)}
                                    className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10"
                                  >
                                    <Check size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={t("kanban.cancel")}
                                    onClick={() => setConfirmingDelete(false)}
                                    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/55"
                                  >
                                    <X size={14} />
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={t("kanban.delete")}
                                  onClick={() => setConfirmingDelete(true)}
                                  className="ml-auto rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </form>
                        </>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <p className="mt-5 px-1 text-[11px] leading-5 text-muted-foreground">{t("kanban.hint")}</p>
    </FeaturePage>
  );
}
