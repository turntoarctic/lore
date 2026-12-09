/** 认证:token 存取(localStorage "lore-token")与 login/logout/fetchMe。 */
import type { AuthUser, LoginRequest, LoginResponse } from "../contracts";
import { BASE, check } from "./api-client";

const TOKEN_KEY = "lore-token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

/** 业务 API 共用:带 token 的 Authorization 头(未登录时为空对象)。 */
export function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** 登录:成功后写入 token,返回用户 */
export async function login(body: LoginRequest): Promise<AuthUser> {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await check<LoginResponse>(res);
  setToken(data.token);
  return data.user;
}

/** 退出:调用接口(失败也照常清 token) */
export async function logout(): Promise<void> {
  try {
    await fetch(`${BASE}/auth/logout`, {
      method: "POST",
      headers: authHeaders(),
    });
  } catch {
    // 网络失败不阻断登出
  } finally {
    clearToken();
  }
}

/** 当前用户;token 无效(401)时抛错 */
export async function fetchMe(): Promise<AuthUser> {
  const res = await fetch(`${BASE}/auth/me`, { headers: authHeaders() });
  return check<AuthUser>(res);
}
