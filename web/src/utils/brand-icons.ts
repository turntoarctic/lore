/**
 * 把目录条目解析为品牌图标。
 *
 * 两个命名空间分开维护：MCP 服务器 id 与 CLI 应用 id 可能冲突
 * （`exa` 既是托管的搜索 MCP，也是已安装的 CLI），但它们不是同一个产品。
 * 调用方需指明自己渲染的是哪个商店。
 *
 * 这里的一切都是对生成表的纯查找，因此商店页面不含图标逻辑，
 * 本模块保持可测试。
 */

import {
  BRAND_ICONS,
  CLI_ICON_SLUGS,
  MCP_ICON_SLUGS,
  type BrandIcon,
} from "@/utils/brand-icons.generated";

export type BrandNamespace = "mcp" | "cli";

/**
 * *namespace* 中 *id* 对应的图标，没有则为 `null`。
 *
 * `null` 是常见情况而非失败：覆盖本来就是部分的（见 `brand-slugs.ts`），
 * 字母组合图案是设计好的回退，而不是降级。
 */
export function brandIconFor(
  namespace: BrandNamespace,
  id: string,
): BrandIcon | null {
  const table = namespace === "mcp" ? MCP_ICON_SLUGS : CLI_ICON_SLUGS;
  for (const key of candidateKeys(id)) {
    const slug = table[key];
    if (slug) return BRAND_ICONS[slug] ?? null;
  }
  return null;
}

/**
 * 为 *id* 尝试的键，精确形式优先。
 *
 * 精确优先很重要：一些目录 id 本来就以 `-cli` 结尾
 * （`1password-cli`、`android-cli`、`minimax-cli`），如果规范化器总是
 * 剥掉该后缀，就会去查 `1password` 并一无所获。更宽松的形式只为
 * *重命名*的安装存在——MCP 商店允许安装者选择本地名称，常见的修改是
 * 大小写和分隔符的变化。
 */
function candidateKeys(id: string): string[] {
  const raw = String(id ?? "").trim();
  if (!raw) return [];
  const lowered = raw.toLowerCase();
  const dashed = lowered.replace(/[\s_.]+/g, "-");
  const stripped = dashed.replace(/^cli-/, "").replace(/-cli$/, "");
  return [...new Set([raw, lowered, dashed, stripped])];
}

/**
 * 字母组合回退使用的最多两个首字母。
 *
 * 按词处理："Google Maps" → "GM"，"firecrawl" → "FI"。回退到前两个字符，
 * 这样单个 CJK 词也能渲染出内容。
 */
export function brandInitials(name: string): string {
  const cleaned = String(name ?? "").trim();
  if (!cleaned) return "?";
  const words = cleaned.split(/[\s\-_./]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export type { BrandIcon };
