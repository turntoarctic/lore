/** Knowledge feature API：文档上传/列表/删除。 */
import i18n from "../../i18n";
import type { DocumentInfo, DocumentList, UploadResult } from "../../contracts";
import { BASE, check } from "../../lib/api-client";

/** 上传文档（multipart，字段名 file） */
export async function uploadDocument(file: File): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE}/documents`, { method: "POST", body: form });
  return check<UploadResult>(res);
}

/** 获取文档列表 */
export async function listDocuments(): Promise<DocumentInfo[]> {
  const res = await fetch(`${BASE}/documents`);
  const data = await check<DocumentList>(res);
  return data.items;
}

/** 删除文档（204，无响应体） */
export async function deleteDocument(id: string): Promise<void> {
  const res = await fetch(`${BASE}/documents/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(i18n.t("knowledge.request_failed", { status: res.status }));
}
