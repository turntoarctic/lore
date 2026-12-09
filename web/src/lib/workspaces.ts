/** Workspace API：列表与新建（console 各页共享）。 */
import type { CreateWorkspaceRequest, WorkspaceInfo, WorkspaceList } from "../contracts";
import { BASE, check } from "./api-client";

/** 全部工作区 */
export async function listWorkspaces(): Promise<WorkspaceInfo[]> {
  const res = await fetch(`${BASE}/workspaces`);
  return (await check<WorkspaceList>(res)).items;
}

/** 新建工作区 */
export async function createWorkspace(name: string): Promise<WorkspaceInfo> {
  const body: CreateWorkspaceRequest = { name };
  const res = await fetch(`${BASE}/workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return check<WorkspaceInfo>(res);
}
