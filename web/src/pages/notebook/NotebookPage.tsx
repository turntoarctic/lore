/** 笔记本控制台(收藏夹,布局 1:1 参考 NotebookConsole,配色/命名沿用
 *  Lore):列表页为卡片网格(色点/名称/记录数/相对时间,hover 改名,末尾
 *  虚线新建卡),点卡片进单个笔记本的记录列表——kind 图标 + content 摘要 +
 *  summary + 相对时间,conversation_id 存在可「定位原文」回跳 chat,
 *  记录行内删除确认;新建/改名走名称+色板对话框,删除在详情页头确认。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FeaturePage, PageHeader, pageActionClass, pageGridClass } from "@/components/layout/feature-page";
import ColorSwatches, { DEFAULT_NOTEBOOK_COLOR } from "@/components/notebook/ColorSwatches";
import NotebookRecordRow from "@/components/notebook/NotebookRecordRow";
import { useChatRuntime } from "@/context/chat-runtime";
import { exactTime, relativeTime } from "@/lib/relative-time";
import { PATH_OF } from "@/lib/views";
import {
  createNotebook,
  deleteNotebook,
  deleteNotebookRecord,
  listNotebookRecords,
  listNotebooks,
  updateNotebook,
} from "@/lib/notebooks";
import type { NotebookInfo, NotebookRecordInfo, NotebookUpdate } from "../../contracts";

interface Props {
  workspaceId: string;
}

type DialogState = null | { mode: "create" } | { mode: "edit"; target: NotebookInfo };

export default function NotebookPage({ workspaceId }: Props) {
  const { t } = useTranslation();
  const runtime = useChatRuntime();
  const navigate = useNavigate();
  const [notebooks, setNotebooks] = useState<NotebookInfo[] | null>(null); // null = 首次加载
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [records, setRecords] = useState<NotebookRecordInfo[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  // 新建/改名对话框草稿(名称+色板)
  const [dialog, setDialog] = useState<DialogState>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(DEFAULT_NOTEBOOK_COLOR);
  const [confirmDelete, setConfirmDelete] = useState(false); // 详情页头删除确认

  const load = useCallback(async () => {
    const items = await listNotebooks(workspaceId);
    setNotebooks(items);
    // 记录数逐本取(本子少而小,一次明细读足够;失败的那本计 0,不拖垮列表)
    const tallies = await Promise.all(
      items.map(async (nb) => {
        try {
          return [nb.id, (await listNotebookRecords(workspaceId, nb.id)).length] as const;
        } catch {
          return [nb.id, 0] as const;
        }
      }),
    );
    setCounts(Object.fromEntries(tallies));
  }, [workspaceId]);

  useEffect(() => {
    let cancelled = false;
    setNotebooks(null);
    setCounts({});
    setSelectedId(null);
    setError("");
    load().catch((e) => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : String(e));
        setNotebooks([]); // 拉取失败落到空态 + 重试,别让骨架挂死
      }
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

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

  // 选中一本:拉记录(最新在前)
  const open = useCallback(
    (id: string) => {
      setSelectedId(id);
      setRecords(null);
      setConfirmDelete(false);
      setError("");
      listNotebookRecords(workspaceId, id)
        .then((items) =>
          setRecords([...items].sort((a, b) => b.created_at.localeCompare(a.created_at))),
        )
        .catch((e) => {
          setRecords([]);
          setError(e instanceof Error ? e.message : String(e));
        });
    },
    [workspaceId],
  );

  const back = () => {
    setSelectedId(null);
    setRecords(null);
    setConfirmDelete(false);
  };

  const openCreate = () => {
    setName("");
    setColor(DEFAULT_NOTEBOOK_COLOR);
    setDialog({ mode: "create" });
  };

  const openEdit = (nb: NotebookInfo) => {
    setName(nb.name);
    setColor(nb.color ?? DEFAULT_NOTEBOOK_COLOR);
    setDialog({ mode: "edit", target: nb });
  };

  const create = () =>
    void run(async () => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const created = await createNotebook(workspaceId, { name: trimmed, color });
      setDialog(null);
      setNotebooks((prev) => [...(prev ?? []), created]);
      setCounts((prev) => ({ ...prev, [created.id]: 0 }));
      open(created.id);
    });

  // 保存只发改动过的字段(PATCH 约定:未传字段不动)
  const saveEdit = (target: NotebookInfo) =>
    void run(async () => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const patch: NotebookUpdate = {};
      if (trimmed !== target.name) patch.name = trimmed;
      if (color !== (target.color ?? DEFAULT_NOTEBOOK_COLOR)) patch.color = color;
      if (Object.keys(patch).length > 0) {
        const next = await updateNotebook(workspaceId, target.id, patch);
        setNotebooks((prev) => (prev ?? []).map((nb) => (nb.id === next.id ? next : nb)));
      }
      setDialog(null);
    });

  const destroyNotebook = () =>
    void run(async () => {
      if (!selectedId) return;
      await deleteNotebook(workspaceId, selectedId);
      const gone = selectedId;
      setConfirmDelete(false);
      setSelectedId(null);
      setRecords(null);
      setNotebooks((prev) => (prev ?? []).filter((nb) => nb.id !== gone));
      setCounts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== gone)));
    });

  const removeRecord = (id: string) =>
    run(async () => {
      if (!selectedId) return;
      await deleteNotebookRecord(workspaceId, selectedId, id);
      setRecords((prev) => (prev ?? []).filter((row) => row.id !== id));
      setCounts((prev) => ({
        ...prev,
        [selectedId]: Math.max(0, (prev[selectedId] ?? 1) - 1),
      }));
    });

  // 定位原文:与侧栏选中会话同一条路(setActiveId + 导航到 chat)
  const locate = (record: NotebookRecordInfo) => {
    if (!record.conversation_id) return;
    runtime.setActiveId(record.conversation_id);
    navigate(PATH_OF.chat);
  };

  const banner = error ? (
    <div
      role="alert"
      className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive px-3 py-2 text-sm text-destructive"
    >
      <span className="min-w-0 truncate">{error}</span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => (selectedId ? open(selectedId) : void run(load))}
          className="rounded-md px-2 py-0.5 text-xs underline-offset-2 hover:underline"
        >
          {t("notebook.retry")}
        </button>
        <button
          type="button"
          aria-label={t("palette.close")}
          onClick={() => setError("")}
          className="rounded-md p-1 hover:bg-muted/55"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  ) : null;

  const dialogNode = dialog && (
    <Dialog open onOpenChange={(o) => { if (!o) setDialog(null); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{dialog.mode === "create" ? t("notebook.new") : t("notebook.rename")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (dialog.mode === "create") create();
            else saveEdit(dialog.target);
          }}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="notebook-name">{t("notebook.name")}</Label>
            <Input
              id="notebook-name"
              autoFocus
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("notebook.name_placeholder")}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>{t("notebook.color")}</Label>
            <ColorSwatches label={t("notebook.color")} value={color} onChange={setColor} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>
              {t("notebook.cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim() || busy}>
              {dialog.mode === "create" ? t("notebook.create") : t("notebook.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  if (!selectedId) {
    const list = notebooks ?? [];
    const total = list.reduce((sum, nb) => sum + (counts[nb.id] ?? 0), 0);
    return (
      <FeaturePage>
        <PageHeader
          icon={NotebookPen}
          title={t("notebook.title")}
          description={t("notebook.description")}
          meta={
            notebooks ? (
              <span className="text-[12.5px] tabular-nums text-muted-foreground">
                {t("notebook.count", { count: total })}
              </span>
            ) : undefined
          }
          action={
            <button
              type="button"
              onClick={openCreate}
              className={pageActionClass("primary")}
            >
              <Plus size={14} strokeWidth={2} /> {t("notebook.new")}
            </button>
          }
        />
        {banner}
        {notebooks === null ? (
          <div aria-busy="true" className={pageGridClass(2)}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-muted/40" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-5 py-10 text-center">
            <NotebookPen size={22} className="text-muted-foreground/60" />
            <div className="text-sm font-medium">{t("notebook.empty")}</div>
            <p className="text-xs text-muted-foreground">{t("notebook.empty_hint")}</p>
            <button type="button" onClick={openCreate} className={"mt-1 " + pageActionClass("primary")}>
              <Plus size={14} strokeWidth={2} /> {t("notebook.new")}
            </button>
          </div>
        ) : (
          <nav aria-label={t("notebook.title")}>
            <div className={pageGridClass(2)}>
              {list.map((nb) => (
                <NotebookCard
                  key={nb.id}
                  notebook={nb}
                  count={counts[nb.id]}
                  onOpen={() => open(nb.id)}
                  onEdit={() => openEdit(nb)}
                />
              ))}
              <button
                type="button"
                onClick={openCreate}
                className="flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-border text-[13px] text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus size={18} strokeWidth={1.7} />
                {t("notebook.new")}
              </button>
            </div>
          </nav>
        )}
        {dialogNode}
      </FeaturePage>
    );
  }

  const selected = notebooks?.find((nb) => nb.id === selectedId) ?? null;
  return (
    <FeaturePage>
      <PageHeader
        title={
          <span className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label={t("notebook.back")}
              onClick={back}
              className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft size={16} />
            </button>
            <span
              aria-hidden
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: selected?.color ?? DEFAULT_NOTEBOOK_COLOR }}
            />
            <span className="min-w-0 truncate">{selected?.name ?? ""}</span>
          </span>
        }
        meta={
          records ? (
            <span className="text-[12.5px] tabular-nums text-muted-foreground">
              {t("notebook.count", { count: records.length })}
            </span>
          ) : undefined
        }
        action={
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label={t("notebook.rename")}
              disabled={!selected}
              onClick={() => selected && openEdit(selected)}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Pencil size={15} strokeWidth={1.6} />
            </button>
            {confirmDelete ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                {t("notebook.delete_question")}
                <button
                  type="button"
                  aria-label={t("notebook.delete")}
                  disabled={busy}
                  onClick={destroyNotebook}
                  className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10"
                >
                  <Check size={14} />
                </button>
                <button
                  type="button"
                  aria-label={t("notebook.cancel")}
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/55"
                >
                  <X size={14} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                aria-label={t("notebook.delete")}
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Trash2 size={15} strokeWidth={1.6} />
              </button>
            )}
          </div>
        }
      />
      {banner}
      {records === null ? (
        <div aria-busy="true" className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-19 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      ) : records.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-5 py-10 text-center">
          <NotebookPen size={22} className="text-muted-foreground/60" />
          <div className="text-sm font-medium">{t("notebook.records_empty")}</div>
          <p className="text-xs text-muted-foreground">{t("notebook.records_empty_hint")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {records.map((record) => (
            <NotebookRecordRow
              key={record.id}
              record={record}
              onLocate={record.conversation_id ? () => locate(record) : undefined}
              onDelete={() => removeRecord(record.id)}
            />
          ))}
        </div>
      )}
      {dialogNode}
    </FeaturePage>
  );
}

/** 列表卡片:色点 + 名称 + 记录数 · 相对时间,hover 显改名笔(hover:none 常显)。 */
function NotebookCard({
  notebook,
  count,
  onOpen,
  onEdit,
}: {
  notebook: NotebookInfo;
  count: number | undefined;
  onOpen: () => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="group/nb relative min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full min-h-28 w-full flex-col rounded-xl border border-border/65 bg-card p-4 text-left transition-all hover:-translate-y-px hover:border-foreground/20 hover:shadow-[0_4px_14px_-8px_rgba(0,0,0,0.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-2.5 pr-1">
          <span
            aria-hidden
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: notebook.color ?? DEFAULT_NOTEBOOK_COLOR }}
          />
          <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold leading-snug">
            {notebook.name}
          </span>
        </span>
        <span className="mt-2 flex items-center gap-1.5 text-[11.5px] tabular-nums text-muted-foreground">
          {t("notebook.count", { count: count ?? 0 })}
          <span aria-hidden>·</span>
          <time title={exactTime(notebook.created_at)}>{relativeTime(notebook.created_at)}</time>
        </span>
      </button>
      <button
        type="button"
        aria-label={`${notebook.name}: ${t("notebook.rename")}`}
        onClick={onEdit}
        className="absolute right-2 top-2 rounded-lg p-1.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/nb:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Pencil size={13} />
      </button>
    </div>
  );
}
