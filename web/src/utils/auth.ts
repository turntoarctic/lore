import { invalidateClientCache } from "./client-cache";
import { resetChatWorkspacesCache } from "./chat-workspaces-cache";
import { browserStorage } from "@/core/storage";
import { apiFetch, apiUrl, setRuntimeAuthEnabled } from "@/utils/api";
import { updateRecoveryPrincipal } from "@/utils/recovery-principal";

// 认证状态在运行时从后端解析（`/api/auth/status`），
// 而不是来自构建期/环境常量：浏览器产物永远看不到
// 认证由后端在运行时配置；前端只负责探测它。
// 那些不应被打包进产物的配置。组件通过
// `useAuthStatus` hook（web/hooks/useAuthStatus.ts）观察它；`apiFetch` 的
// 重定向门控由 `setRuntimeAuthEnabled` 驱动，`fetchAuthStatus` 会在下方调用它。

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
  user_id?: string;
  username?: string;
  role?: string;
  is_admin?: boolean;
  /** 服务端账户预设；没有本地账户的身份为 null。 */
  preset?: "standard" | "learner" | "custom" | null;
  /** 头像标记：""、"icon:<name>:<color>" 或 "img:<version>"。 */
  avatar?: string;
  learning_policy?: {
    age_band: string;
    locked_persona: string;
    allowed_capabilities: string[];
    default_capability: string;
    allowed_surfaces?: string[];
    reading?: {
      allow_upload: boolean;
      material_ids: string[];
      extensions: string[];
    };
  } | null;
}

const AUTH_STATUS_CACHE_MS = 5_000;
const AUTH_BOUNDARY_KEY = "lore.authBoundary";
let authGeneration = 0;
let boundaryListenerInstalled = false;
let authStatusRequest: Promise<AuthStatus | null> | null = null;
let cachedAuthStatus: { value: AuthStatus | null; expiresAt: number } | null =
  null;

export function invalidateAuthStatusCache(): void {
  // 工作区名称按账户隔离。登录、登出或跨标签页的认证边界变更，
  // 都不能让下一次挂载渲染出上一个账户的数据行。
  resetChatWorkspacesCache();
  invalidateClientCache("navigation:");
  authGeneration += 1;
  authStatusRequest = null;
  cachedAuthStatus = null;
  updateRecoveryPrincipal(null);
}

function broadcastAuthBoundary(): void {
  // 通知其他标签页重新检查服务端；绝不通过共享的浏览器存储传递或信任
  // 身份主体。不删除任何私有恢复记录。
  if (typeof window === "undefined") return;
  try { browserStorage.writeRaw("local", AUTH_BOUNDARY_KEY, `${Date.now()}:${Math.random()}`); }
  catch { /* 存储可能不可用；本标签页仍按失败关闭处理。 */ }
}

function listenForAuthBoundary(): void {
  if (boundaryListenerInstalled || typeof window === "undefined") return;
  boundaryListenerInstalled = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== AUTH_BOUNDARY_KEY) return;
    invalidateAuthStatusCache();
    void fetchAuthStatus();
  });
}

/**
 * 调用后端检查当前会话是否已认证。
 * 网络错误时返回 null，由调用方决定如何处理。
 */
export function fetchAuthStatus(): Promise<AuthStatus | null> {
  listenForAuthBoundary();
  if (cachedAuthStatus && cachedAuthStatus.expiresAt > Date.now()) {
    return Promise.resolve(cachedAuthStatus.value);
  }
  if (!authStatusRequest) {
    const generation = authGeneration;
    const request = (async () => {
      try {
        const res = await apiFetch(apiUrl("/api/auth/status"));
        if (!res.ok) return null;
        const status: AuthStatus = await res.json();
        // 记录真实的认证状态，使 apiFetch 的会话内 401 → /login 重定向
        // 只在认证确实启用时触发。
        return status;
      } catch {
        return null;
      }
    })()
      .then((status) => {
        if (generation !== authGeneration) return null;
        if (status !== null) setRuntimeAuthEnabled(Boolean(status.enabled));
        updateRecoveryPrincipal(status);
        cachedAuthStatus = {
          value: status,
          // 不可用的后端要尽快重试；稳定的答案可以在一次导航期间
          // 在 shell 与设置 providers 之间共享。
          expiresAt: Date.now() + (status === null ? 1_000 : AUTH_STATUS_CACHE_MS),
        };
        return status;
      })
      .finally(() => {
        if (authStatusRequest === request) authStatusRequest = null;
      });
    authStatusRequest = request;
  }
  return authStatusRequest;
}

/**
 * 向后端 POST 凭据。成功时返回 true。
 */
export async function login(
  username: string,
  password: string,
): Promise<{ ok: boolean; error?: string; mustChangePassword?: boolean }> {
  try {
    const res = await apiFetch(apiUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      // 这里的 401 意味着“凭据错误”，而不是会话过期——以内联表单错误的方式
      // 处理，而不是触发全局登录重定向。
      skipAuthRedirect: true,
    });

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        must_change_password?: boolean;
      };
      invalidateAuthStatusCache();
      broadcastAuthBoundary();
      return { ok: true, mustChangePassword: Boolean(data.must_change_password) };
    }

    const data = await res.json().catch(() => ({}));
    return { ok: false, error: extractDetail(data.detail) ?? "Login failed" };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

/**
 * 将 FastAPI 的错误 detail 规范化为普通字符串。
 * FastAPI 可能返回字符串形式的 detail（HTTPException），
 * 也可能返回校验错误对象数组（422 Unprocessable Entity）。
 */
function extractDetail(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0];
    if (typeof first === "object" && first !== null && "msg" in first)
      return String((first as { msg: unknown }).msg);
  }
  return "Request failed";
}

/**
 * 注册新账户。第一个注册的用户将成为 admin。
 */
export async function register(
  username: string,
  password: string,
): Promise<{
  ok: boolean;
  role?: string;
  is_first_user?: boolean;
  error?: string;
}> {
  try {
    const res = await apiFetch(apiUrl("/api/auth/register"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      // 注册校验失败（例如 400/401）应以内联方式呈现，
      // 而不是把用户弹到全局登录重定向。
      skipAuthRedirect: true,
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      invalidateAuthStatusCache();
      broadcastAuthBoundary();
      return { ok: true, role: data.role, is_first_user: data.is_first_user };
    }
    return { ok: false, error: extractDetail(data.detail) };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

/**
 * 检查用户存储是否为空（第一个用户将成为 admin）。
 */
export async function checkIsFirstUser(): Promise<boolean> {
  try {
    const res = await apiFetch(apiUrl("/api/auth/is_first_user"));
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data.is_first_user);
  } catch {
    return false;
  }
}

/**
 * POST 登出端点以清除会话 cookie。
 */
export async function logout(): Promise<void> {
  invalidateAuthStatusCache();
  try {
    await apiFetch(apiUrl("/api/auth/logout"), {
      method: "POST",
    });
  } catch {
    // 忽略——无论如何都会重定向
  } finally {
    invalidateAuthStatusCache();
    broadcastAuthBoundary();
  }
}
