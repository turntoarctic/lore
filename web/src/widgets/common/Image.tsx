import type { CSSProperties, ImgHTMLAttributes } from "react";

/**
 * lore 图片组件：直接渲染 <img>。
 *
 * 在 <img> 基础上补齐两件事：`fill` 翻译成绝对定位铺满；静态资源对象
 * （{ src } 形态）自动解包。其余纯展示 props（alt/className/onLoad 等）
 * 原样透传。
 */

type StaticImageData = { src: string; height?: number; width?: number };

export type LoreImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src?: string | StaticImageData;
  fill?: boolean;
  priority?: boolean;
  quality?: number;
  placeholder?: string;
  blurDataURL?: string;
  unoptimized?: boolean;
  onLoadingComplete?: (img: HTMLImageElement) => void;
};

export default function Image({
  src,
  alt = "",
  fill,
  priority: _priority,
  quality: _quality,
  placeholder: _placeholder,
  blurDataURL: _blurDataURL,
  unoptimized: _unoptimized,
  onLoadingComplete,
  style,
  ...rest
}: LoreImageProps) {
  const resolvedSrc = typeof src === "string" ? src : (src?.src ?? "");
  const finalStyle: CSSProperties | undefined = fill
    ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...style }
    : style;

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      style={finalStyle}
      onLoad={
        onLoadingComplete
          ? (event) => onLoadingComplete(event.currentTarget)
          : rest.onLoad
      }
      {...rest}
    />
  );
}
