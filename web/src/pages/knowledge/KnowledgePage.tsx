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

export default function KnowledgePage() {
  const { t, i18n } = useTranslation();
  const [docs, setDocs] = useState<DocumentInfo[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleUpload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await uploadDocument(file);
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
      await deleteDocument(id);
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
        <div className="rounded-lg border border-red-900 bg-red-950/60 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="flex items-center gap-3">
        <Input
          ref={fileInputRef}
          type="file"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="flex-none w-auto border-0 bg-transparent p-0 shadow-none dark:bg-transparent"
        />
        <Button
          onClick={() => void handleUpload()}
          disabled={!file || busy}
          className="shrink-0 bg-blue-600 text-white hover:bg-blue-500"
        >
          {busy ? t("knowledge.processing") : t("knowledge.upload")}
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-800 bg-gray-900/40 px-4 py-1">
        <Table className="text-sm">
          <TableHeader>
            <TableRow className="border-gray-800 text-left text-gray-400 hover:bg-transparent">
              <TableHead className="py-3 text-gray-400">{t("knowledge.col.filename")}</TableHead>
              <TableHead className="py-3 text-gray-400">{t("knowledge.col.chunks")}</TableHead>
              <TableHead className="py-3 text-gray-400">{t("knowledge.col.uploaded_at")}</TableHead>
              <TableHead className="py-3" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {docs.map((d) => (
              <TableRow key={d.id} className="border-gray-800">
                <TableCell className="break-all whitespace-normal">
                  {d.filename}
                </TableCell>
                <TableCell>{d.chunk_count}</TableCell>
                <TableCell className="text-gray-400">
                  {new Date(d.created_at).toLocaleString(i18n.language)}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    onClick={() => void handleDelete(d.id)}
                    disabled={busy}
                    variant="ghost"
                    size="sm"
                    className="text-xs text-red-400 hover:bg-red-950 hover:text-red-300"
                  >
                    {t("knowledge.delete")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {docs.length === 0 && (
              <TableRow className="border-gray-800 hover:bg-transparent">
                <TableCell
                  colSpan={4}
                  className="py-8 text-center whitespace-normal text-gray-500"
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
