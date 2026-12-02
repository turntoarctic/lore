import { useCallback, useEffect, useRef, useState } from "react";
import { deleteDocument, listDocuments, uploadDocument } from "./api";
import type { DocumentInfo } from "../../contracts";

export default function KnowledgePage() {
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
        <input
          ref={fileInputRef}
          type="file"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="text-sm text-gray-400 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-800 file:px-3 file:py-1.5 file:text-sm file:text-gray-200 hover:file:bg-gray-700"
        />
        <button
          onClick={() => void handleUpload()}
          disabled={!file || busy}
          className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm hover:bg-blue-500 disabled:opacity-40"
        >
          {busy ? "处理中…" : "上传"}
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-800 bg-gray-900/40 px-4 py-1">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-400">
              <th className="py-3 font-medium">文件名</th>
              <th className="py-3 font-medium">分块数</th>
              <th className="py-3 font-medium">上传时间</th>
              <th className="py-3" />
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id} className="border-t border-gray-800">
                <td className="py-2.5 break-all">{d.filename}</td>
                <td className="py-2.5">{d.chunk_count}</td>
                <td className="py-2.5 text-gray-400">
                  {new Date(d.created_at).toLocaleString("zh-CN")}
                </td>
                <td className="py-2.5 text-right">
                  <button
                    onClick={() => void handleDelete(d.id)}
                    disabled={busy}
                    className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-950 disabled:opacity-40"
                  >
                    删除
                  </button>
                </td>
              </tr>
            ))}
            {docs.length === 0 && (
              <tr>
                <td colSpan={4} className="py-8 text-center text-gray-500">
                  暂无文档，请上传第一个文件
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
