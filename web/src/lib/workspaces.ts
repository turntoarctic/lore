/** Workspace API:列表与新建(console 各页共享)。 */
import type { CreateWorkspaceRequest, WorkspaceInfo, WorkspaceList } from "../contracts";
import { BASE, check } from "./api-client";
import { authHeaders } from "./auth";

/** 当前用户可见的工作区(个人区 + 共享默认区) */
export async function listWorkspaces(): Promise<WorkspaceInfo[]> {
  const res = await fetch(`${BASE}/workspaces`, { headers: authHeaders() });
  return (await check<WorkspaceList>(res)).items;
}

/** 新建工作区(挂到当前用户名下) */
export async function createWorkspace(name: string): Promise<WorkspaceInfo> {
  const body: CreateWorkspaceRequest = { name };
  const res = await fetch(`${BASE}/workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(body),
  });
  return check<WorkspaceInfo>(res);
}
