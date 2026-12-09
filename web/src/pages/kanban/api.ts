/** 看板页 API:任务看板 CRUD(挂在 /api/workspaces/{wid}/tasks 下)。 */
import type { TaskCreate, TaskInfo, TaskList, TaskUpdate } from "../../contracts";
import i18n from "../../i18n";
import { BASE, check } from "../../lib/api-client";
import { authHeaders } from "../../lib/auth";

/** 任务列表(archived=false 仅未归档,true 仅归档;服务端已按列序+位置排序) */
export async function listTasks(workspaceId: string, archived = false): Promise<TaskInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/tasks?archived=${archived}`,
    { headers: authHeaders() },
  );
  return (await check<TaskList>(res)).items;
}

/** 新建任务(默认 todo 列) */
export async function createTask(workspaceId: string, body: TaskCreate): Promise<TaskInfo> {
  const res = await fetch(`${BASE}/workspaces/${encodeURIComponent(workspaceId)}/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(body),
  });
  return check<TaskInfo>(res);
}

/** 部分更新(只发改动的字段;可空列传 null 清空,NOT NULL 列不传 null) */
export async function updateTask(
  workspaceId: string,
  taskId: string,
  body: TaskUpdate,
): Promise<TaskInfo> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return check<TaskInfo>(res);
}

/** 删除任务(204) */
export async function deleteTask(workspaceId: string, taskId: string): Promise<void> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}
