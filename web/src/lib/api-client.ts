/** 共享 fetch 基础设施：API 前缀 + 统一错误处理。 */

export const BASE = "/api";

/** 非 2xx 时抛错，否则解析 JSON */
export async function check<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`请求失败: HTTP ${res.status}`);
  return (await res.json()) as T;
}
