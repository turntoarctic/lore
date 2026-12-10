import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Search } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { useOutsideClick } from "@/hooks/use-outside-click";
import { Tooltip } from "@/core/ui/Tooltip";
import { useResourceReuse } from "./ResourceReuse";
import type { ResourceKind } from "@/utils/resource-reuse";

export type TrayPlacement = "up" | "down";

const OPTION = "[data-tray-option]:not(:disabled)";
const EASE_OUT = [0.16, 1, 0.3, 1] as const;
/** 列表与按钮之间、以及列表与窗口边缘之间保留的空间。 */
const GAP = 8;
const MARGIN = 12;
/** 低于此值时首选一侧过于局促，尝试另一侧。 */
const ROOMY = 240;

interface Room {
  side: TrayPlacement;
  /** 列表在该侧不超出窗口的最大高度。 */
  max: number;
  left: number;
  top?: number;
  bottom?: number;
}

/**
 * 从 `trigger` 打开的列表的可用位置。它保持被要求的一侧，
 * 除非该侧过于局促而另一侧空间更多；且它绝不高于
 * 最终获得的空间——选项在其内部滚动。
 */
function roomFor(
  trigger: DOMRect,
  preferred: TrayPlacement,
  align: "start" | "end",
): Room {
  const below = window.innerHeight - trigger.bottom - GAP - MARGIN;
  const above = trigger.top - GAP - MARGIN;
  const [mine, other] = preferred === "down" ? [below, above] : [above, below];
  const side = mine < ROOMY && other > mine ? (preferred === "down" ? "up" : "down") : preferred;
  const width = Math.min(328, window.innerWidth - 32);
  const left = Math.max(
    MARGIN,
    Math.min(
      align === "end" ? trigger.right - width : trigger.left,
      window.innerWidth - width - MARGIN,
    ),
  );
  return {
    side,
    max: Math.max(0, Math.floor(side === "down" ? below : above)),
    left,
    ...(side === "down"
      ? { top: trigger.bottom + GAP }
      : { bottom: window.innerHeight - trigger.top + GAP }),
  };
}

/**
 * 输入框下方图层中的一个控件：安静的按钮，在框旁打开一个短列表。
 *
 * 列表从按钮处向页面的自由空间生长，并以同样方式快速收回——
 * 它是菜单，不是对话框。方向键在选项间移动，
 * Escape 把焦点交还按钮，点击其他任何地方都会将其收起。
 * 列表在每次打开时重新挂载，因此上次输入的搜索词不会留在里面。
 */
export function TrayMenu({
  icon,
  label,
  value,
  active = false,
  dots,
  valueIcon,
  fold,
  placement,
  align = "start",
  open: openProp,
  onOpenChange,
  children,
}: {
  icon: ReactNode;
  label: string;
  /** 当前选择的内容，显示在标签之后。 */
  value?: string;
  /** 选择与默认值不同，因此值以强调色显示。 */
  active?: boolean;
  dots?: ReactNode;
  /** 显示在标签之后，按钮折叠时保留：以图标呈现的当前选择。 */
  valueIcon?: ReactNode;
  /**
   * 静置时只显示图标，指向、聚焦或打开时展开。`false`
   * 暂时显示文字，构建方式相同，使一个会话中途开始折叠的按钮
   * ——刚选择的模式——能原地折叠。
   */
  fold?: boolean;
  placement: TrayPlacement;
  /** 列表与按钮的哪条边对齐。 */
  align?: "start" | "end";
  /** 受控展开状态，供其他地方的命令打开此列表。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: (close: () => void) => ReactNode;
}) {
  const [openState, setOpenState] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const open = openProp ?? openState;
  const reduced = useReducedMotion();
  const id = useId();
  const triggerId = `${id}-trigger`;
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  // 现场查询而不是存在 ref 中：`close` 在列表渲染期间被交给他处，
  // 而它将焦点归还的按钮永远是这一个。
  const close = useCallback(() => {
    setOpen(false);
    document.getElementById(triggerId)?.focus({ preventScroll: true });
  }, [setOpen, triggerId]);
  useOutsideClick(rootRef, open, () => setOpen(false), panelRef);

  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    let previous = "";
    const place = () => {
      const trigger = document.getElementById(triggerId)?.getBoundingClientRect();
      if (trigger) {
        const key = [
          trigger.left, trigger.right, trigger.top, trigger.bottom,
          window.innerWidth, window.innerHeight,
        ].join(":");
        if (key !== previous) {
          previous = key;
          setRoom(roomFor(trigger, placement, align));
        }
      }
      // 受控 /persona 命令展开期间托盘可能移动。
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [open, placement, align, triggerId]);

  // 落在下一次按键所在之处：有搜索框则搜索框，
  // 否则当前选择项，否则第一个选项。
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      const target =
        panel?.querySelector<HTMLElement>("[data-tray-search]") ??
        panel?.querySelector<HTMLElement>(`${OPTION}[aria-selected="true"]`) ??
        panel?.querySelector<HTMLElement>(OPTION);
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const options = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(OPTION) ?? [],
    );
    if (!options.length) return;
    event.preventDefault();
    const index = options.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? options.length - 1
          : event.key === "ArrowDown"
            ? (index + 1) % options.length
            : index <= 0
              ? options.length - 1
              : index - 1;
    options[next]?.focus();
    options[next]?.scrollIntoView({ block: "nearest" });
  };

  // 从其依附的边缘生长；退场时只轻微漂移，
  // 因此关闭不会读作第二个事件。
  const side = room?.side ?? placement;
  const lift = side === "down" ? -6 : 6;
  return (
    <div
      ref={rootRef}
      className={`dt-tray-menu is-${align}`}
      onKeyDown={open ? onKeyDown : undefined}
    >
      {/* 悬停时也有名称：窄列中托盘只保留图标。
          可折叠按钮则以展开的方式自我说明。 */}
      <Tooltip
        label={label}
        description={value}
        side={placement === "up" ? "top" : "bottom"}
        suppressed={open || fold !== undefined}
        className="min-w-0"
      >
      <button
        id={triggerId}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-active={active || undefined}
        onClick={() => setOpen(!open)}
        data-fold={fold || undefined}
        className="dt-tray-button"
      >
        {icon}
        {fold === undefined ? (
          <>
            <span className="dt-tray-label">{label}</span>
            {dots}
            {value && <span className="dt-tray-value">{value}</span>}
            <ChevronDown size={12} strokeWidth={2} aria-hidden className="dt-tray-chevron" />
          </>
        ) : (
          <>
            <TrayReveal>
              <span className="dt-tray-label">{label}</span>
              {dots}
            </TrayReveal>
            {valueIcon && <span className="dt-tray-value-icon">{valueIcon}</span>}
            <TrayReveal>
              {value && <span className="dt-tray-value">{value}</span>}
              <ChevronDown size={12} strokeWidth={2} aria-hidden className="dt-tray-chevron" />
            </TrayReveal>
          </>
        )}
      </button>
      </Tooltip>
      {/* 在旧浏览器中脱离托盘的容器查询堆叠上下文。 */}
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {open && (
            <m.div
              ref={panelRef}
              id={id}
              role="dialog"
              aria-label={label}
              className={`dt-tray-popover is-${side} is-${align}`}
              style={{
                position: "fixed",
                left: room?.left,
                right: "auto",
                top: room?.top ?? "auto",
                bottom: room?.bottom ?? "auto",
                maxHeight: room?.max,
                visibility: room ? undefined : "hidden",
              }}
              onPointerDown={(event) => event.stopPropagation()}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: lift, scale: 0.97 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
                transition: { duration: reduced ? 0 : 0.18, ease: EASE_OUT },
              }}
              exit={{
                opacity: 0,
                y: reduced ? 0 : lift / 2,
                scale: reduced ? 1 : 0.985,
                transition: { duration: reduced ? 0 : 0.1, ease: [0.4, 0, 1, 1] },
              }}
            >
              {children(close)}
            </m.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/**
 * 可折叠托盘按钮能收起的文字。外层 span 在空与内容宽度之间
 * 动画其唯一的网格列；中间一层裁剪；内层承载间距，
 * 使折叠后不留空隙。
 */
function TrayReveal({ children }: { children: ReactNode }) {
  return (
    <span className="dt-tray-reveal">
      <span>
        <span className="dt-tray-reveal-run">{children}</span>
      </span>
    </span>
  );
}

/** 一个列表的选项；`multi` 表示可同时选中多个。 */
export function TrayList({
  label,
  multi = false,
  bare = false,
  children,
}: {
  label: string;
  multi?: boolean;
  /** 为独立展示绘制的图标：更大，背后没有底板。 */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="listbox"
      aria-label={label}
      aria-multiselectable={multi || undefined}
      data-bare={bare || undefined}
      className="dt-tray-list"
    >
      {children}
    </div>
  );
}

/** 列表内一组带标题的选项。 */
/** 一组带标题的选项；``hint`` 一次性说明其中每个选项的作用。 */
export function TraySection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      aria-describedby={hint ? `${id}-hint` : undefined}
      className="dt-tray-group"
    >
      <div className="dt-tray-section">
        <span id={id}>{title}</span>
        {hint ? (
          <span id={`${id}-hint`} className="dt-tray-section-hint">
            {hint}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

export function TrayOption({
  selected,
  onSelect,
  leading,
  title,
  meta,
  disabled = false,
}: {
  selected: boolean;
  onSelect: () => void;
  leading: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-tray-option
      disabled={disabled}
      onClick={onSelect}
      className="dt-tray-row"
    >
      <span aria-hidden className="dt-tray-lead">
        {leading}
      </span>
      <span className="min-w-0 flex-1">
        <span className="dt-tray-row-title">{title}</span>
        {meta ? <span className="dt-tray-row-meta">{meta}</span> : null}
      </span>
      <span aria-hidden className="dt-tray-check">
        <Check size={11} strokeWidth={3} />
      </span>
    </button>
  );
}

export function TraySearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="dt-tray-search">
      <Search size={13} strokeWidth={1.8} aria-hidden />
      <input
        data-tray-search
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </label>
  );
}

/**
 * 这些选择是否延续到下一轮——与资源面板相同的策略，
 * 做成一个小开关。
 */
export function TrayReuse({ kinds }: { kinds: readonly ResourceKind[] }) {
  const context = useResourceReuse();
  const { t } = useTranslation();
  if (!context) return null;
  const enabled = kinds.every((kind) => context.policy[kind]);
  return (
    <label className="dt-tray-reuse">
      <input
        type="checkbox"
        className="sr-only"
        checked={enabled}
        onChange={(event) => kinds.forEach((kind) => context.setEveryTurn(kind, event.target.checked))}
      />
      <span aria-hidden className="dt-tray-switch" />
      {t("Every turn")}
    </label>
  );
}

export function TrayFoot({ children }: { children: ReactNode }) {
  return <div className="dt-tray-foot">{children}</div>;
}
