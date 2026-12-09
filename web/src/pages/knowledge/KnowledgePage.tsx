import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { deleteDocument, listDocuments, uploadDocument } from "./api";
import type { DocumentInfo } from "../../contracts";

export default function KnowledgePage({ workspaceId }: { workspaceId: string }) {
  const { t, i18n } = useTranslation();
  const [docs, setDocs] = useState<DocumentInfo[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments(workspaceId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [workspaceId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleUpload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await uploadDocument(workspaceId, file);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setError(null);
    try {
      await deleteDocument(workspaceId, id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="rounded-lg border border-destructive px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex items-center gap-3">
        <Input
          ref={fileInputRef}
          type="file"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="w-auto flex-none"
        />
        <Button
          onClick={() => void handleUpload()}
          disabled={!file || busy}
          className="shrink-0"
        >
          {busy ? t("knowledge.processing") : t("knowledge.upload")}
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border px-4 py-1">
        <Table className="text-sm">
          <TableHeader>
            <TableRow>
              <TableHead className="py-3">{t("knowledge.col.filename")}</TableHead>
              <TableHead className="py-3">{t("knowledge.col.chunks")}</TableHead>
              <TableHead className="py-3">{t("knowledge.col.uploaded_at")}</TableHead>
              <TableHead className="py-3" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {docs.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="break-all whitespace-normal">
                  {d.filename}
                </TableCell>
                <TableCell>{d.chunk_count}</TableCell>
                <TableCell>
                  {new Date(d.created_at).toLocaleString(i18n.language)}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    onClick={() => void handleDelete(d.id)}
                    disabled={busy}
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                  >
                    {t("knowledge.delete")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {docs.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="py-8 text-center whitespace-normal text-muted-foreground"
                >
                  {t("knowledge.empty")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
