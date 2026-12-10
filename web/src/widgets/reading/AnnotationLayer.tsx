import type { AnnotationItem, NormalisedRect } from "@/utils/reading-api";
import { useTranslation } from "react-i18next";
import Tooltip from "@/core/ui/Tooltip";

/** 调色板每种颜色的墨色，经过调校以确保叠加在白底黑字上时依然清晰可读。 */
const COLOR_INK: Record<string, string> = {
  yellow: "250 220 90",
  green: "140 219 148",
  blue: "122 192 250",
  pink: "250 161 199",
  purple: "199 174 250",
};

function ink(color: string): string {
  return COLOR_INK[color] ?? COLOR_INK.yellow;
}

export interface AnnotationLayerProps {
  annotations: AnnotationItem[];
  highlightedAnnotationId?: string | null;
  flashRects?: NormalisedRect[];
  onAnnotationClick?: (annotation: AnnotationItem) => void;
}

/**
 * 在渲染出的单个单元之上绘制已保存标注的覆盖层。
 *
 * 完全基于标注归一化矩形的百分比定位，因此无需测量，
 * 在缩放和面板尺寸变化时依然保持正确。
 *
 * `multiply` 混合模式让高亮看起来像荧光笔划过，而不是盖在文字上的
 * 一个色块：下方的文字保持完全可读，而不会被染色。
 *
 * 该层本身可点击穿透（`pointer-events-none`）；只有标注本身接收
 * 点击，因此高亮绝不会阻挡下方图层的文本选择。
 */
export function AnnotationLayer({
  annotations,
  highlightedAnnotationId,
  flashRects,
  onAnnotationClick,
}: AnnotationLayerProps) {
  const { t } = useTranslation();
  return (
    <div className="pointer-events-none absolute inset-0">
      {annotations.map((annotation) =>
        annotation.rects.map((rect, index) => {
          const [x0, y0, x1, y1] = rect;
          const isFocused =
            annotation.annotation_id === highlightedAnnotationId;
          const isUnderline = annotation.kind === "underline";
          const label =
            annotation.note ||
            annotation.quote ||
            t(
              annotation.kind === "citation"
                ? "Citation"
                : isUnderline
                  ? "Underline"
                  : "Highlight",
            );
          return (
            <span
              key={`${annotation.annotation_id}-${index}`}
              className={[
                "pointer-events-auto absolute cursor-pointer transition-[box-shadow,filter] duration-150 [&>span]:h-full [&>span]:w-full [&>span>button]:h-full [&>span>button]:w-full",
                isUnderline ? "" : "mix-blend-multiply",
                isFocused ? "ring-2 ring-[var(--ring)] ring-offset-1" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={{
                left: `${x0 * 100}%`,
                top: `${y0 * 100}%`,
                width: `${Math.max(0, x1 - x0) * 100}%`,
                height: `${Math.max(0, y1 - y0) * 100}%`,
                background: isUnderline
                  ? undefined
                  : `rgb(${ink(annotation.color)} / ${isFocused ? 0.85 : 0.6})`,
                borderBottom: isUnderline
                  ? `2px solid rgb(${ink(annotation.color)})`
                  : undefined,
                borderRadius: isUnderline ? 0 : 2,
              }}
            >
              <Tooltip label={label}>
                <button
                  type="button"
                  aria-label={label}
                  onClick={() => onAnnotationClick?.(annotation)}
                  className="block cursor-pointer"
                >
                  {annotation.author === "assistant" && index === 0 && (
                    <span
                      aria-hidden
                      className="absolute -top-1 -right-1 h-1.5 w-1.5 rounded-full bg-[var(--primary)] shadow-sm"
                    />
                  )}
                </button>
              </Tooltip>
            </span>
          );
        }),
      )}
      {(flashRects ?? []).map((rect, index) => {
        const [x0, y0, x1, y1] = rect;
        return (
          <span
            key={`flash-${index}`}
            aria-hidden
            className="dt-reader-flash absolute rounded-[2px]"
            style={{
              left: `${x0 * 100}%`,
              top: `${y0 * 100}%`,
              width: `${Math.max(0, x1 - x0) * 100}%`,
              height: `${Math.max(0, y1 - y0) * 100}%`,
            }}
          />
        );
      })}
    </div>
  );
}
