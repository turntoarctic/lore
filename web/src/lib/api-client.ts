/** 共享 fetch 基础设施：API 前缀 + 统一错误处理。 */
import i18n from "../i18n";

export const BASE = "/api";

/** 非 2xx 时抛错，否则解析 JSON */
export async function check<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
  return (await res.json()) as T;
}
