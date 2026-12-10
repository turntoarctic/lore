import { apiFetch, apiUrl } from "@/utils/api";

/** 与 `deeptutor/api/routers/space_cli_apps.py` 对应。 */
export const CLI_APPS_BASE_PATH = "/api/space/cli-apps";

/** 代码来自哪里——"我该安装它吗？"唯一诚实的输入。 */
export type CliAppTrust = "first-party" | "third-party";

export type CliAppRuntime = "python" | "node" | "none";

/** 一个已安装应用，从调用账户的视角看。 */
export interface CliApp {
  id: string;
  display_name: string;
  description: string;
  category: string;
  /** 聊天智能体调用它所用的名称，例如 `cli_blender`。 */
  tool_name: string;
  entry_point: string;
  runtime: CliAppRuntime;
  installed_at: string;
  version: string;
  /** 此安装固定的提交或引用；浮动时为 `""`。 */
  pin: string;
  trust: CliAppTrust;
  /** 管理员是否已授予该账户访问权限。 */
  granted: boolean;
  /** 是否已为该账户启用。未授权时必为 false。 */
  enabled: boolean;
  /** 快照不再列出它时为 false：可卸载，但不可再安装。 */
  in_catalog: boolean;
}

/** 列表即使不为空也可能不可用的原因。 */
export interface CliAppAccess {
  /** 管理员为 true：所有已安装应用均可用。 */
  unrestricted: boolean;
  /** 该账户的授权完全禁止代码执行时为 true。 */
  exec_denied: boolean;
}

export interface CliAppState {
  apps: CliApp[];
  access: CliAppAccess;
  /** 官方安装所固定的、经过审核的 CLI-Anything 提交。 */
  catalog_pin: string;
  /** 安装输出，仅在安装响应中出现。 */
  log?: string;
}

export interface CliCatalogEntry {
  id: string;
  display_name: string;
  description: string;
  category: string;
  origin: string;
  trust: CliAppTrust;
  requires: string;
  homepage: string;
  source_url: string;
  entry_point: string;
  runtime: CliAppRuntime;
  install_kind: string;
  /** 将被安装的依赖或包，包括任何固定版本。 */
  install_target: string;
  installable: boolean;
  /** 安装是否解析为单一固定版本。 */
  pinned: boolean;
  /** 仅在 `installable` 为 false 时存在，为人类阅读而写。 */
  unsupported_reason: string;
  install_notes: string;
  installed: boolean;
}

export interface CliCatalogPage {
  entries: CliCatalogEntry[];
  /** 最后一页取完后为空。 */
  next_cursor: string;
  total: number;
  categories: Record<string, number>;
  catalog_pin: string;
}

/**
 * 被拒绝的请求，携带后端的原因，以及——对于失败的安装——其输出。
 * 日志是失败安装中唯一可操作的信息，因此随错误一起返回，
 * 而不是留在服务端。
 */
export class CliAppError extends Error {
  readonly code: string;
  readonly log: string;

  constructor(message: string, code = "", log = "") {
    super(message);
    this.name = "CliAppError";
    this.code = code;
    this.log = log;
  }
}

async function asJson(response: Response) {
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    let code = "";
    let log = "";
    try {
      const body = await response.json();
      const detail = (body as { detail?: unknown } | null)?.detail;
      if (detail && typeof detail === "object") {
        const shaped = detail as {
          code?: unknown;
          message?: unknown;
          log?: unknown;
        };
        code = String(shaped.code ?? "");
        log = String(shaped.log ?? "");
        if (shaped.message) message = String(shaped.message);
      } else if (detail) {
        message = String(detail);
      }
    } catch {
      /* 保留状态行 */
    }
    throw new CliAppError(message, code, log);
  }
  return response.json();
}

function str(value: unknown, fallback = ""): string {
  return value === undefined || value === null ? fallback : String(value);
}

function normalizeApp(raw: unknown): CliApp {
  const item = (raw ?? {}) as Record<string, unknown>;
  return {
    id: str(item.id),
    display_name: str(item.display_name),
    description: str(item.description),
    category: str(item.category),
    tool_name: str(item.tool_name),
    entry_point: str(item.entry_point),
    runtime: (str(item.runtime, "python") as CliAppRuntime) ?? "python",
    installed_at: str(item.installed_at),
    version: str(item.version),
    pin: str(item.pin),
    trust: (str(item.trust, "third-party") as CliAppTrust) ?? "third-party",
    granted: Boolean(item.granted),
    enabled: Boolean(item.enabled),
    // 字段缺失解读为"仍在目录中"：把它当作已下架会让一个可用的应用
    // 隐藏在警告之后。
    in_catalog: item.in_catalog === undefined ? true : Boolean(item.in_catalog),
  };
}

function normalizeState(raw: unknown): CliAppState {
  const data = (raw ?? {}) as Record<string, unknown>;
  const access = (data.access ?? {}) as Record<string, unknown>;
  return {
    apps: Array.isArray(data.apps) ? data.apps.map(normalizeApp) : [],
    access: {
      unrestricted: Boolean(access.unrestricted),
      exec_denied: Boolean(access.exec_denied),
    },
    catalog_pin: str(data.catalog_pin),
    ...(data.log === undefined ? {} : { log: str(data.log) }),
  };
}

function normalizeEntry(raw: unknown): CliCatalogEntry {
  const item = (raw ?? {}) as Record<string, unknown>;
  return {
    id: str(item.id),
    display_name: str(item.display_name),
    description: str(item.description),
    category: str(item.category),
    origin: str(item.origin),
    trust: (str(item.trust, "third-party") as CliAppTrust) ?? "third-party",
    requires: str(item.requires),
    homepage: str(item.homepage),
    source_url: str(item.source_url),
    entry_point: str(item.entry_point),
    runtime: (str(item.runtime, "python") as CliAppRuntime) ?? "python",
    install_kind: str(item.install_kind),
    install_target: str(item.install_target),
    installable: Boolean(item.installable),
    pinned: Boolean(item.pinned),
    unsupported_reason: str(item.unsupported_reason),
    install_notes: str(item.install_notes),
    installed: Boolean(item.installed),
  };
}

export async function getCliApps(): Promise<CliAppState> {
  const response = await apiFetch(apiUrl(`${CLI_APPS_BASE_PATH}/apps`), {
    cache: "no-store",
  });
  return normalizeState(await asJson(response));
}

export async function setCliAppEnabled(
  appId: string,
  enabled: boolean,
): Promise<CliAppState> {
  const response = await apiFetch(
    apiUrl(`${CLI_APPS_BASE_PATH}/apps/${encodeURIComponent(appId)}/enabled`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    },
  );
  return normalizeState(await asJson(response));
}

export async function getCliCatalog(
  query: {
    q?: string;
    category?: string;
    installableOnly?: boolean;
    cursor?: string;
    limit?: number;
  } = {},
): Promise<CliCatalogPage> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.installableOnly === false) params.set("installable_only", "false");
  if (query.cursor) params.set("cursor", query.cursor);
  if (query.limit) params.set("limit", String(query.limit));
  const search = params.toString();
  const response = await apiFetch(
    apiUrl(`${CLI_APPS_BASE_PATH}/catalog${search ? `?${search}` : ""}`),
    { cache: "no-store" },
  );
  const data = await asJson(response);
  const counts = (data?.categories ?? {}) as Record<string, unknown>;
  return {
    entries: Array.isArray(data?.entries)
      ? data.entries.map(normalizeEntry)
      : [],
    next_cursor: str(data?.next_cursor),
    total: typeof data?.total === "number" ? data.total : 0,
    categories: Object.fromEntries(
      Object.entries(counts).map(([category, count]) => [
        category,
        typeof count === "number" ? count : 0,
      ]),
    ),
    catalog_pin: str(data?.catalog_pin),
  };
}

/** 仅管理员；非管理员调用方会从该路由直接得到 403。 */
export async function installCliApp(appId: string): Promise<CliAppState> {
  const response = await apiFetch(
    apiUrl(
      `${CLI_APPS_BASE_PATH}/catalog/${encodeURIComponent(appId)}/install`,
    ),
    { method: "POST" },
  );
  return normalizeState(await asJson(response));
}

/** 仅管理员。 */
export async function uninstallCliApp(appId: string): Promise<CliAppState> {
  const response = await apiFetch(
    apiUrl(`${CLI_APPS_BASE_PATH}/apps/${encodeURIComponent(appId)}`),
    { method: "DELETE" },
  );
  return normalizeState(await asJson(response));
}
