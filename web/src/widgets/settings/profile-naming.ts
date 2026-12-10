// 连接配置档案的自动命名。
//
// 新档案创建时就以供应商命名（见 SettingsContext 中的 `addProfile`）。
// 只要用户没有输入自定义名称，我们希望名称在切换供应商时继续跟随
// 供应商 —— 因此以 "Brave" 创建的档案在供应商换成 Jina 时会变为
// "Jina"，而被用户改名为 "My search" 的档案保持不变。
//
// 这个启发式规则刻意设计为无状态（不添加额外的持久化字段）：名称为空
// 或仍等于上一个供应商的标签时，视为"自动"；一旦发生偏离，就视为用户
// 所有，绝不再被覆盖。

export function nextProfileName(
  currentName: string,
  previousProviderLabel: string,
  nextProviderLabel: string,
): string {
  // 绝不用空标签覆盖（例如"选择供应商…"）。
  if (!nextProviderLabel) return currentName;
  const trimmed = (currentName ?? "").trim();
  if (trimmed === "" || trimmed === (previousProviderLabel ?? "").trim()) {
    return nextProviderLabel;
  }
  return currentName;
}
