/**
 * 管理后台用户搜索框所使用的大小写不敏感用户名过滤器。
 * 空查询 / 纯空白查询会原样返回输入列表。
 *
 * 对 `{ username }` 进行泛型化（而非导入 UserRecord），
 * 使该模块保持无别名依赖，可被 node 单元测试加载。
 */
export function filterUsersByQuery<T extends { username: string }>(
  users: T[],
  query: string,
): T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return users;
  return users.filter((user) =>
    user.username.toLowerCase().includes(normalized),
  );
}
