import { createElement, useState } from "react";
import {
  Cherry,
  Cloud,
  Compass,
  Cookie,
  Droplet,
  Feather,
  Flame,
  Heart,
  Leaf,
  Lightbulb,
  Moon,
  Music,
  Shield,
  Sparkles,
  Sprout,
  Star,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  AVATAR_COLOR_NAMES,
  AVATAR_COLORS,
  AVATAR_ICON_NAMES,
  fallbackAvatarFor,
  parseAvatarMarker,
} from "@/utils/avatar";
import { avatarImageUrl } from "@/utils/profile-api";

/**
 * 用户头像。标记解析和确定性回退逻辑位于
 * lib/avatar.ts（纯函数、已做单元测试）；本组件将图标名映射为
 * lucide 组件并渲染标记。
 *
 * 管理员在任意尺寸下都有琥珀色圆环，且当头像足够大以保证徽标清晰可辨时
 * （>= 40px）会额外显示一个小盾牌徽标。
 */

// 必须覆盖 AVATAR_ICON_NAMES（lib/avatar.ts）中的每个名称。
export const AVATAR_ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles,
  sprout: Sprout,
  leaf: Leaf,
  feather: Feather,
  cloud: Cloud,
  droplet: Droplet,
  sun: Sun,
  moon: Moon,
  flame: Flame,
  star: Star,
  heart: Heart,
  lightbulb: Lightbulb,
  compass: Compass,
  cherry: Cherry,
  cookie: Cookie,
  music: Music,
};

// 重新导出，让选择器 UI 只需一个导入位置。
export {
  AVATAR_COLOR_NAMES,
  AVATAR_COLORS,
  AVATAR_ICON_NAMES,
  fallbackAvatarFor,
};

const ADMIN_RING_COLOR = "#e0a83c";

interface UserAvatarProps {
  username: string;
  /** 将 "img:" 标记解析为图片 URL 时需要。 */
  userId?: string;
  /** 头像标记；为空或未定义时渲染确定性回退头像。 */
  avatar?: string;
  /** 管理员显示琥珀色圆环（尺寸 >= 40 时还有盾牌徽标）。 */
  role?: string;
  size?: number;
  className?: string;
  /** 父组件已提供身份提示（tooltip）。 */
  suppressTitle?: boolean;
}

export function UserAvatar({
  username,
  userId,
  avatar = "",
  role,
  size = 28,
  className,
  suppressTitle = false,
}: UserAvatarProps) {
  const { t } = useTranslation();
  const [imageBroken, setImageBroken] = useState(false);
  // 重新上传会改变标记版本；给新 URL 一次重新加载的机会。
  // 依据 react.dev 的"prop 变化时调整 state"指南，在渲染期重置（而非使用 effect）。
  const imageKey = `${userId ?? ""}:${avatar}`;
  const [lastImageKey, setLastImageKey] = useState(imageKey);
  if (imageKey !== lastImageKey) {
    setLastImageKey(imageKey);
    setImageBroken(false);
  }

  const isAdmin = role === "admin";
  const showBadge = isAdmin && size >= 40;
  const descriptor = parseAvatarMarker(avatar);
  const isImage =
    descriptor.kind === "image" && Boolean(userId) && !imageBroken;

  // 存储的标记可能引用当前构建不认识的图标/颜色（旧客户端或手工设置的标记）。
  // 需对照已知集合进行校验，失败时回退到确定性头像，避免渲染为空白
  // （AVATAR_COLORS[未知值] 会是 undefined，导致头像不可见）。
  const fallback = fallbackAvatarFor(username);
  let iconName: string;
  let colorName: string;
  if (descriptor.kind === "icon") {
    iconName =
      descriptor.icon in AVATAR_ICONS ? descriptor.icon : fallback.icon;
    colorName =
      descriptor.color in AVATAR_COLORS ? descriptor.color : fallback.color;
  } else {
    iconName = fallback.icon;
    colorName = fallback.color;
  }

  const ringStyle = isAdmin
    ? {
        outline: `${Math.max(1.5, size / 18)}px solid ${ADMIN_RING_COLOR}`,
        outlineOffset: `${Math.max(1, size / 28)}px`,
      }
    : undefined;
  const adminLabel = t("Administrator");

  return (
    <span
      className={`relative inline-flex shrink-0 ${className ?? ""}`}
      style={{ width: size, height: size }}
      title={suppressTitle ? undefined : isAdmin ? `${username} — ${adminLabel}` : username}
      aria-label={isAdmin ? `${username} (${adminLabel})` : username}
    >
      {isImage ? (
        /* 后端 URL 是动态的且携带 cookie 认证；直接渲染 <img>。 */
        <img
          src={avatarImageUrl(userId as string, avatar)}
          alt=""
          width={size}
          height={size}
          onError={() => setImageBroken(true)}
          className="h-full w-full rounded-full object-cover"
          style={ringStyle}
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center rounded-full text-white"
          style={{ backgroundColor: AVATAR_COLORS[colorName], ...ringStyle }}
        >
          {createElement(AVATAR_ICONS[iconName] ?? Sparkles, {
            size: Math.round(size * 0.55),
            strokeWidth: 1.8,
          })}
        </span>
      )}
      {showBadge && (
        <span
          className="absolute flex items-center justify-center rounded-full"
          style={{
            right: -size / 14,
            bottom: -size / 14,
            width: Math.round(size * 0.38),
            height: Math.round(size * 0.38),
            backgroundColor: "#f7ecd4",
            border: "2px solid var(--background)",
            color: "#8a5d0b",
          }}
          aria-hidden
        >
          <Shield size={Math.round(size * 0.2)} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}
