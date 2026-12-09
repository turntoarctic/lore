/** 注册页私有 API:后端注册未开放(恒 403),表单提交按钮保持 disabled。 */
import type { LoginRequest } from "../../contracts";
import { BASE, check } from "../../lib/api-client";

export async function register(body: LoginRequest): Promise<void> {
  const res = await fetch(`${BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return check<void>(res);
}
