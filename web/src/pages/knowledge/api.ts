/** Knowledge feature API:文档上传/列表/删除。 */
import i18n from "../../i18n";
import type { DocumentInfo, DocumentList, UploadResult } from "../../contracts";
import { BASE, check } from "../../lib/api-client";
import { authHeaders } from "../../lib/auth";

/** 上传文档(multipart,字段名 file) */
export async function uploadDocument(workspaceId: string, file: File): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE}/workspaces/${encodeURIComponent(workspaceId)}/documents`, {
    method: "POST",
    body: form,
    headers: authHeaders(),
  });
  return check<UploadResult>(res);
}

/** 获取文档列表 */
export async function listDocuments(workspaceId: string): Promise<DocumentInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/documents`,
    { headers: authHeaders() },
  );
  const data = await check<DocumentList>(res);
  return data.items;
}

/** 删除文档(204,无响应体) */
export async function deleteDocument(workspaceId: string, docId: string): Promise<void> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/documents/${encodeURIComponent(docId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}
