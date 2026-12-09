/** 保存到笔记本对话框:选已有本子或新建一个,成功落一条
 *  chat_snippet 收藏记录(带 conversation/message 回链)后短暂展示
 *  成功态并自动关闭;失败留在框内给真实错误。 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, NotebookPen, Plus } from "lucide-react";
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
import { addNotebookRecord, createNotebook, listNotebooks } from "@/lib/notebooks";
import type { NotebookInfo } from "../../contracts";

interface Props {
  workspaceId: string;
  /** 要收藏的助手消息全文 */
  content: string;
  conversationId: string | null;
  /** 回链的数据库消息 id(未入库的本地消息为 null) */
  messageId: string | null;
  onClose: () => void;
}

export default function SaveToNotebookModal({
  workspaceId,
  content,
  conversationId,
  messageId,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const [notebooks, setNotebooks] = useState<NotebookInfo[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>(""); // "" = 新建
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null); // 成功后短暂停留的本子名
  const closedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    listNotebooks(workspaceId)
      .then((items) => {
        if (cancelled) return;
        setNotebooks(items);
        setSelectedId(items[0]?.id ?? ""); // 无本子时默认新建
      })
      .catch((e) => {
        if (!cancelled) {
          setNotebooks([]);
          setError(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const close = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose();
  };

  const submit = async () => {
    if (busy || saved) return;
    setError(null);
    if (!selectedId && !name.trim()) return;
    setBusy(true);
    try {
      let targetId = selectedId;
      let targetName = notebooks?.find((nb) => nb.id === selectedId)?.name ?? "";
      if (!targetId) {
        const created = await createNotebook(workspaceId, { name: name.trim(), color: null });
        targetId = created.id;
        targetName = created.name;
      }
      await addNotebookRecord(workspaceId, targetId, {
        content,
        summary: null,
        kind: "chat_snippet",
        conversation_id: conversationId,
        message_id: messageId,
      });
      setSaved(targetName);
      setTimeout(close, 1100);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("chat.save_notebook_title")}</DialogTitle>
        </DialogHeader>
        {saved ? (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-border/65 px-3 py-2.5 text-sm">
            <Check size={16} className="text-primary" />
            {t("chat.save_notebook_success", { name: saved })}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="flex flex-col gap-4"
          >
            <div className="max-h-56 overflow-y-auto" role="radiogroup" aria-label={t("chat.save_notebook_title")}>
              {(notebooks ?? []).map((nb) => (
                <label
                  key={nb.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-muted/55 focus-within:bg-muted/55"
                >
                  <input
                    type="radio"
                    name="save-notebook-target"
                    checked={selectedId === nb.id}
                    onChange={() => setSelectedId(nb.id)}
                    className="accent-primary"
                  />
                  <NotebookPen size={15} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{nb.name}</span>
                </label>
              ))}
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-muted/55 focus-within:bg-muted/55">
                <input
                  type="radio"
                  name="save-notebook-target"
                  checked={selectedId === ""}
                  onChange={() => setSelectedId("")}
                  className="accent-primary"
                />
                <Plus size={15} className="shrink-0 text-muted-foreground" />
                {t("chat.save_notebook_new")}
              </label>
              {selectedId === "" && (
                <div className="flex flex-col gap-2 pb-1 pl-7 pt-1">
                  <Label htmlFor="save-notebook-name" className="sr-only">
                    {t("chat.save_notebook_new_name")}
                  </Label>
                  <Input
                    id="save-notebook-name"
                    autoFocus
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("chat.save_notebook_new_name")}
                  />
                </div>
              )}
            </div>
            {error && (
              <div role="alert" className="rounded-xl border border-destructive px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                {t("notebook.cancel")}
              </Button>
              <Button type="submit" disabled={busy || (!selectedId && !name.trim())}>
                {t("chat.save_notebook_confirm")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
