import { memo, useState } from "react";
import { ChevronDown, X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChatFileLink } from "@/widgets/common/ChatFileLink";
import type { MessageAttachment } from "@/modules/chat/ChatStateAdapter";

/**
 * 引用树中的一行：一个附件、一个 Space 引用、一个人设等。
 * 各类型渲染一致（单色图标 + 类型前缀 + 标签）——视觉统一正是目的。
 */
export interface ContextTreeItem {
  key: string;
  // 一个 lucide 图标，或任何具有相同调用签名的图形
  // （品牌 SVG 标记在调用处被转换为此类型）。
  icon: LucideIcon;
  /** 类型前缀（"Book"、"Notebook"...），已翻译。 */
  kind: string;
  /** 条目标题；会截断。 */
  label: string;
  /** 图片附件的 16px 缩略图——替代图标。 */
  thumbnailUrl?: string;
  /** 可选的点击动作（如打开附件预览）。 */
  onClick?: () => void;
  /** 一行支持桌面文件操作的已持久化文件。 */
  attachment?: MessageAttachment;
  /** 可选的移除动作（仅输入框）。 */
  onRemove?: () => void;
}

/**
 * 连接线图形：一条细的圆角折线（不是带边框的方框——那会读成
 * 待办复选框）。为 "up" 变体绘制（┌：从文本域升起，转向右）；
 * 镜像/向下变体通过 CSS 变换从它派生。
 */
function ElbowMark({
  direction,
  mirrored,
}: {
  direction: "up" | "down";
  mirrored: boolean;
}) {
  const flip = [
    direction === "down" ? "-scale-y-100" : "",
    mirrored ? "-scale-x-100" : "",
  ]
    .join(" ")
    .trim();
  return (
    <svg
      aria-hidden
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      className={`mt-[3.5px] shrink-0 self-start text-[var(--muted-foreground)]/45 ${flip}`}
    >
      {/* 从框边出发的竖臂、圆角、横臂 */}
      <path
        d="M2 11 V6 Q2 3 5 3 H11"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 摘要切换的折叠内容标记：三个安静的圆点——折叠行的"…"惯用表达。
 * 切换是控件而非引用，因此不带折线；展开后不再有隐藏内容，
 * 该标记让位于一个空白占位，保持文本列对齐。
 */
function FoldMark({ visible }: { visible: boolean }) {
  return (
    <svg
      aria-hidden
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      className="shrink-0 text-[var(--muted-foreground)]/55"
    >
      {visible && (
        <>
          <circle cx="2.2" cy="6" r="1.1" fill="currentColor" />
          <circle cx="6" cy="6" r="1.1" fill="currentColor" />
          <circle cx="9.8" cy="6" r="1.1" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/**
 * Claude-Code 风格的附件树：折线连接符 + 安静的折叠摘要
 * （"N 个引用"），可展开为每个条目一行。
 *
 * direction="up" 是输入框变体——块位于文本域上方，
 * 折线读作输入框向上延伸。direction="down" + align="right"
 * 是已发送消息变体：┘ 折线贴着气泡右缘，行向左延伸。
 */
export default memo(function ContextReferenceTree({
  items,
  direction,
  align = "left",
  summaryNoun,
}: {
  items: ContextTreeItem[];
  direction: "up" | "down";
  align?: "left" | "right";
  /** 折叠摘要使用的已翻译名词（"attachments" / "references"）。 */
  summaryNoun: string;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;

  // 单个条目无需折叠仪式——直接显示。
  const collapsible = items.length > 1;
  const showRows = !collapsible || expanded;
  const mirrored = align === "right";
  const alignClass = mirrored ? "items-end" : "items-start";
  // 镜像行反转 flex 顺序，使折线位于右缘（贴着气泡），
  // 内容向左延伸。
  const rowDirClass = mirrored ? "flex-row-reverse" : "";

  const rows = showRows
    ? items.map((item) => {
        const Inner = (
          <>
            <ElbowMark direction={direction} mirrored={mirrored} />
            {item.thumbnailUrl ? (
              <img
                src={item.thumbnailUrl}
                alt=""
                aria-hidden
                className="h-4 w-4 shrink-0 rounded-[4px] border border-[var(--border)]/60 object-cover"
              />
            ) : (
              <item.icon
                size={13}
                strokeWidth={1.7}
                className="shrink-0 text-[var(--muted-foreground)]"
              />
            )}
            <span className="shrink-0 font-medium text-[var(--muted-foreground)]">
              {item.kind}
            </span>
            <span className="min-w-0 truncate text-[var(--muted-foreground)]/80">
              {item.label}
            </span>
          </>
        );
        const actionClass = `flex min-w-0 items-center gap-1.5 rounded-md text-left transition-colors hover:text-[var(--foreground)] [&>span]:hover:text-[var(--foreground)] ${rowDirClass}`;
        return (
          <span
            key={item.key}
            className={`group/ref flex max-w-full items-center gap-1.5 text-[12px] leading-[1.6] ${rowDirClass}`}
          >
            {item.attachment && item.onClick ? (
              <ChatFileLink
                attachment={item.attachment}
                onOpen={item.onClick}
                className={actionClass}
                ariaLabel={`${item.kind} ${item.label}`}
              >
                {Inner}
              </ChatFileLink>
            ) : item.onClick ? (
              <button
                type="button"
                onClick={item.onClick}
                className={actionClass}
              >
                {Inner}
              </button>
            ) : (
              Inner
            )}
            {item.onRemove ? (
              <button
                type="button"
                onClick={item.onRemove}
                aria-label={t("Remove")}
                className="shrink-0 rounded p-0.5 text-[var(--muted-foreground)]/60 opacity-0 transition-opacity hover:text-[var(--foreground)] focus-visible:opacity-100 group-hover/ref:opacity-100"
              >
                <X size={11} strokeWidth={2} />
              </button>
            ) : null}
          </span>
        );
      })
    : null;

  const summary = collapsible ? (
    <button
      type="button"
      onClick={() => setExpanded((prev) => !prev)}
      aria-expanded={expanded}
      className={`flex items-center gap-1.5 rounded-md text-[12px] font-medium leading-[1.6] text-[var(--muted-foreground)]/80 transition-colors hover:text-[var(--foreground)] ${rowDirClass}`}
    >
      <FoldMark visible={!expanded} />
      <span>
        {items.length} {summaryNoun}
      </span>
      <ChevronDown
        size={11}
        strokeWidth={2}
        className={`shrink-0 transition-transform ${
          // 箭头指向点击后展开行的方向：up 方向的树向上展开，
          // down 方向的树向下展开。
          expanded ? "rotate-180" : direction === "up" ? "" : "-rotate-90"
        }`}
      />
    </button>
  ) : null;

  return (
    <div className={`flex flex-col gap-0.5 ${alignClass}`}>
      {/* "up" 自下而上阅读：行堆叠在切换按钮上方，使块远离文本域生长。
          "down" 相反。 */}
      {direction === "up" ? (
        <>
          {rows}
          {summary}
        </>
      ) : (
        <>
          {summary}
          {rows}
        </>
      )}
    </div>
  );
});
