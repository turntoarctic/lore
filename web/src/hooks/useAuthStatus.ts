import { useEffect, useState } from "react";
import { fetchAuthStatus } from "@/utils/auth";

export interface LearningPolicyState {
  /** 该账号可以打开的界面。其余一切被隐藏，而不是返回 403。 */
  allowedSurfaces: string[];
}

export interface AuthStatusState {
  /** 后端是否启用了认证。 */
  enabled: boolean;
  /** 当前会话是否已认证。 */
  authenticated: boolean;
  /** 已认证的用户是否是管理员。 */
  isAdmin: boolean;
  /** 用于账号级浏览器状态的稳定账号 id。 */
  userId: string | null;
  /** 运行时状态接口不可达时为 false。 */
  statusAvailable: boolean;
  /** 首次状态请求解析完成之前为 true。 */
  loading: boolean;
  /**
   * 来自 ``GET /api/auth/status`` 的生效学习策略。账号没有策略时为 null。
   * 外壳读取 ``allowedSurfaces``，使被拒绝的功能直接缺席，
   * 而不是先提供再拒绝（#1222）。
   */
  learningPolicy: LearningPolicyState | null;
}

const INITIAL: AuthStatusState = {
  enabled: false,
  authenticated: false,
  isAdmin: false,
  userId: null,
  statusAvailable: false,
  loading: true,
  learningPolicy: null,
};

function learningPolicyFromStatus(
  status: Awaited<ReturnType<typeof fetchAuthStatus>>,
): LearningPolicyState | null {
  const policy = status?.learning_policy;
  if (!policy) return null;
  const surfaces = (policy.allowed_surfaces ?? ["chat", "reading"]).filter(
    (surface) => surface.trim().length > 0,
  );
  return { allowedSurfaces: surfaces.length ? surfaces : ["chat", "reading"] };
}

/**
 * 在运行时从后端解析认证状态（`/api/auth/status`）。
 *
 * 前端构建产物与 URL 和认证无关（见 web/lib/api.ts）：认证开关是运行时设置，
 * 从 `data/user/settings/auth.json` 读取，绝不 baked 进构建。需要知道认证是否
 * 开启的组件——为了显示退出登录 / 管理入口——应使用本 hook 而不是构建期
 * 常量，因此它在 Docker（只读 rootfs）、PyPI 生产启动器和源码开发环境下
 * 行为完全一致。
 */
function loadAuthStatus(): Promise<AuthStatusState> {
  return fetchAuthStatus().then((status) => ({
    enabled: Boolean(status?.enabled),
    authenticated: Boolean(status?.authenticated),
    isAdmin: status?.role === "admin",
    userId:
      typeof status?.user_id === "string" && status.user_id.trim()
        ? status.user_id
        : null,
    statusAvailable: status !== null,
    loading: false,
    learningPolicy: learningPolicyFromStatus(status),
  }));
}

export function useAuthStatus(): AuthStatusState {
  const [state, setState] = useState<AuthStatusState>(INITIAL);

  useEffect(() => {
    let alive = true;
    loadAuthStatus().then((next) => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  return state;
}
