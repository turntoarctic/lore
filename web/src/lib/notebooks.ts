/** 笔记本(收藏夹)客户端:NotebookConsole 与 ChatPage 共用,挂在 /api/workspaces/{wid} 下。 */
import type {
  NotebookCreate,
  NotebookInfo,
  NotebookList,
  NotebookRecordInfo,
  NotebookRecordList,
  NotebookUpdate,
  RecordCreate,
} from "../contracts";
import i18n from "../i18n";
import { BASE, check } from "./api-client";
import { authHeaders } from "./auth";

/** 笔记本列表 */
export async function listNotebooks(workspaceId: string): Promise<NotebookInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks`,
    { headers: authHeaders() },
  );
  return (await check<NotebookList>(res)).items;
}

/** 新建笔记本(201) */
export async function createNotebook(
  workspaceId: string,
  body: NotebookCreate,
): Promise<NotebookInfo> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return check<NotebookInfo>(res);
}

/** 改名/换色(PATCH,只动传入字段);跨区/不存在 404 */
export async function updateNotebook(
  workspaceId: string,
  notebookId: string,
  body: NotebookUpdate,
): Promise<NotebookInfo> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks/${encodeURIComponent(notebookId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return check<NotebookInfo>(res);
}

/** 删除笔记本及其收藏记录(204);跨区/不存在 404 */
export async function deleteNotebook(
  workspaceId: string,
  notebookId: string,
): Promise<void> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks/${encodeURIComponent(notebookId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}

/** 一个笔记本的收藏记录列表;跨区/笔记本不存在 404 */
export async function listNotebookRecords(
  workspaceId: string,
  notebookId: string,
): Promise<NotebookRecordInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks/${encodeURIComponent(notebookId)}/records`,
    { headers: authHeaders() },
  );
  return (await check<NotebookRecordList>(res)).items;
}

/** 添加收藏记录(201);跨区/笔记本不存在 404 */
export async function addNotebookRecord(
  workspaceId: string,
  notebookId: string,
  body: RecordCreate,
): Promise<NotebookRecordInfo> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks/${encodeURIComponent(notebookId)}/records`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return check<NotebookRecordInfo>(res);
}

/** 删除单条收藏记录(204);跨区/不存在 404 */
export async function deleteNotebookRecord(
  workspaceId: string,
  notebookId: string,
  recordId: string,
): Promise<void> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/notebooks/${encodeURIComponent(notebookId)}/records/${encodeURIComponent(recordId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}
