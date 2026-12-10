/**
 * 纯头像逻辑——标记解析与确定性的回退。
 *
 * 标记格式（持久化在用户记录中）为：
 *   ""                    — 由用户名确定性派生的图标+颜色
 *   "icon:<name>:<color>" — 显式选择的图标和颜色（键见下方）
 *   "img:<version>"       — 上传的图片，由 /api/auth/avatar 提供
 *
 * 保持不引入 React/lucide 依赖，使 node 单元测试可以固定该行为；
 * UserAvatar 组件在其上把图标名映射到 lucide 组件。
 */

// 与 SessionAvatar 相同的精选图标集合，让整个应用保持统一的视觉语言。
// 顺序很重要：回退哈希会索引这个列表，因此重新排序或删除条目会
// 悄然改变所有用户的回退头像。
export const AVATAR_ICON_NAMES: readonly string[] = [
  "sparkles",
  "sprout",
  "leaf",
  "feather",
  "cloud",
  "droplet",
  "sun",
  "moon",
  "flame",
  "star",
  "heart",
  "lightbulb",
  "compass",
  "cherry",
  "cookie",
  "music",
];

// 使用固定十六进制色值（而非主题变量），让用户选择的颜色在
// Light/Dark/Snow/Glass 主题下观感一致；全部以 4.5:1+ 的对比度承载白色图标。
export const AVATAR_COLORS: Record<string, string> = {
  violet: "#7c5fd3",
  blue: "#3f7cc8",
  teal: "#2a9d8f",
  green: "#4f9d4f",
  amber: "#c98a2d",
  rose: "#d05c7c",
  slate: "#6b7a8c",
  pink: "#bb5fb2",
};

export const AVATAR_COLOR_NAMES = Object.keys(AVATAR_COLORS);

// 廉价且稳定的 FNV-1a 哈希（与 SessionAvatar 相同），使同一个用户名始终
// 映射到相同的回退图标/颜色，无需持久化任何内容。
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function fallbackAvatarFor(username: string): {
  icon: string;
  color: string;
} {
  const hash = hashString(username || "user");
  return {
    icon: AVATAR_ICON_NAMES[hash % AVATAR_ICON_NAMES.length],
    // 用 ">>>" 而不是 ">>"：对 >= 2^31 的哈希做带符号移位会得到负数索引，
    // 那会悄无声息地完全丢掉背景色。
    color: AVATAR_COLOR_NAMES[(hash >>> 4) % AVATAR_COLOR_NAMES.length],
  };
}

export type AvatarDescriptor =
  | { kind: "image"; version: string }
  | { kind: "icon"; icon: string; color: string }
  | { kind: "fallback" };

const ICON_MARKER_RE = /^icon:([a-z0-9-]+):([a-z0-9-]+)$/;

/**
 * 对头像标记进行分类。未知的图标/颜色名称（例如来自过期或手工编辑过的
 * 用户记录）会降级为确定性回退，而不是渲染出一个损坏的头像。
 */
export function parseAvatarMarker(
  marker: string | null | undefined,
): AvatarDescriptor {
  const value = (marker ?? "").trim();
  if (value.startsWith("img:")) {
    return { kind: "image", version: value.slice(4) };
  }
  const match = ICON_MARKER_RE.exec(value);
  if (
    match &&
    AVATAR_ICON_NAMES.includes(match[1]) &&
    AVATAR_COLORS[match[2]]
  ) {
    return { kind: "icon", icon: match[1], color: match[2] };
  }
  return { kind: "fallback" };
}
