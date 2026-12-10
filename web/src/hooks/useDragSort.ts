/**
 * 针对一个仍可点击的列表的指针驱动垂直重排序。
 *
 * 侧栏的行主要是链接和按钮，因此拖拽必须是同一次按压的第二种含义，
 * 而不是需要通过手柄进入的模式。按压只有在移动几个像素之后
 * （触摸时需短暂按住，因为任何移动都更可能是滚动）才变成拖拽，
 * 它原本会触发的点击在松开时被吞掉。任何标记了 ``data-no-drag`` 的元素——
 * 行的菜单按钮、展开箭头、打开的重命名字段——都独享自己的按压。
 *
 * 基于指针事件而非 HTML5 拖放实现：后者无法由触摸驱动，会绘制没人要求的
 * 幽灵图片，也无法控制列表其余部分如何让位。
 *
 * 一次按压拥有一次拖拽，因此整个状态机都位于 pointerdown 闭包内；
 * 只有视图需要绘制的内容才提升到 state 中。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { moveItem } from "@/utils/sidebar-layout";

/** 使鼠标按压变为拖拽所需的移动距离。 */
const POINTER_SLOP = 4;
/** 触摸按压变为拖拽而非滚动前的按住时长。 */
const TOUCH_HOLD_MS = 320;
/** 取消触摸按住的移动距离——手指其实是在滚动。 */
const TOUCH_SLOP = 10;
/** 距滚动边缘多近时列表开始跟随指针。 */
const EDGE_ZONE = 36;
/** 到达最边缘时的自动滚动速度，单位为像素每帧。 */
const EDGE_MAX_SPEED = 18;

interface RowMetrics {
  height: number;
  /** 行中点坐标，滚动不会使其失效。 */
  center: number;
}

/** 视图布局一次拖拽所需的信息；无内容移动时为 null。 */
interface DragView {
  id: string;
  from: number;
  to: number;
  offset: number;
  height: number;
}

export interface DragSortOptions {
  /** 当前渲染顺序的行 id。 */
  ids: readonly string[];
  /** 拖拽落定后接收完整的重排序 id 列表。 */
  onReorder: (nextIds: string[]) => void;
  disabled?: boolean;
  /** 滚动祖先元素，使拖拽能触及折叠区域之外的行。 */
  scrollRef?: React.RefObject<HTMLElement | null>;
}

export interface DragItemProps {
  ref: (element: HTMLElement | null) => void;
  onPointerDown: (event: React.PointerEvent) => void;
  onClickCapture: (event: React.MouseEvent) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  onDragStartCapture: (event: React.DragEvent) => void;
  style: React.CSSProperties;
}

export interface DragSort {
  /** 当前正被拖拽的行 id（如果有）。 */
  draggingId: string | null;
  /** 展开到每行的包裹元素上。 */
  getItemProps: (id: string) => DragItemProps;
}

export function useDragSort({
  ids,
  onReorder,
  disabled = false,
  scrollRef,
}: DragSortOptions): DragSort {
  const [view, setView] = useState<DragView | null>(null);

  // 拖拽闭包在创建它的渲染之后很久仍会读取的实时值。
  // 按压总是发生在设置这些值的提交之后，因此 effect 足够早——
  // 而且渲染期间不允许写 ref。
  const idsRef = useRef(ids);
  const onReorderRef = useRef(onReorder);
  useEffect(() => {
    idsRef.current = ids;
    onReorderRef.current = onReorder;
  });

  const elementsRef = useRef(new Map<string, HTMLElement>());
  const refCallbacksRef = useRef(
    new Map<string, (element: HTMLElement | null) => void>(),
  );
  const teardownRef = useRef<(() => void) | null>(null);
  /** 按压真正移动了内容后置位，使其点击永不触发。 */
  const swallowClickRef = useRef(false);
  const pressedRef = useRef(false);

  const handlePointerDown = useCallback(
    (id: string) => (event: React.PointerEvent) => {
      if (disabled || pressedRef.current) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if ((event.target as HTMLElement | null)?.closest("[data-no-drag]"))
        return;
      const index = idsRef.current.indexOf(id);
      if (index < 0 || idsRef.current.length < 2) return;

      const pointerId = event.pointerId;
      const touch = event.pointerType === "touch";
      const startX = event.clientX;
      const startY = event.clientY;

      pressedRef.current = true;
      swallowClickRef.current = false;

      /** 按压被提升为真正的拖拽后非 null。 */
      let rows: RowMetrics[] | null = null;
      let originY = 0;
      let lastClientY = startY;
      let to = index;
      let holdTimer: number | null = null;
      let frame: number | null = null;

      const scrollTop = () => scrollRef?.current?.scrollTop ?? 0;

      const track = (clientY: number) => {
        if (!rows) return;
        if (rows.length !== idsRef.current.length) {
          // 列表在拖拽期间发生了变化，其几何信息已不再描述屏幕。
          // 宁可松手，也不要盲目地放到某处。
          teardown();
          return;
        }
        lastClientY = clientY;
        const offset = clientY + scrollTop() - originY;
        to = resolveTarget(rows, index, offset);
        setView({ id, from: index, to, offset, height: rows[index].height });
      };

      const followEdges = () => {
        const container = scrollRef?.current;
        if (!rows || !container) return;
        const box = container.getBoundingClientRect();
        let velocity = 0;
        if (lastClientY < box.top + EDGE_ZONE) {
          velocity = -edgeSpeed(box.top + EDGE_ZONE - lastClientY);
        } else if (lastClientY > box.bottom - EDGE_ZONE) {
          velocity = edgeSpeed(lastClientY - (box.bottom - EDGE_ZONE));
        }
        if (velocity !== 0 && scrollContainerBy(container, velocity)) {
          track(lastClientY);
        }
        frame = requestAnimationFrame(followEdges);
      };

      const activate = (clientY: number) => {
        const measured = measureRows(
          idsRef.current,
          elementsRef.current,
          scrollTop(),
        );
        if (!measured || index >= measured.length) {
          teardown();
          return;
        }
        rows = measured;
        originY = startY + scrollTop();
        swallowClickRef.current = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        if (scrollRef?.current) frame = requestAnimationFrame(followEdges);
        track(clientY);
      };

      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        if (rows) {
          moveEvent.preventDefault();
          track(moveEvent.clientY);
          return;
        }
        const dx = Math.abs(moveEvent.clientX - startX);
        const dy = Math.abs(moveEvent.clientY - startY);
        if (touch) {
          // 按住时间未满就移动的手指是在滚动。
          if (Math.max(dx, dy) > TOUCH_SLOP) teardown();
          return;
        }
        if (dy > POINTER_SLOP && dy > dx) activate(moveEvent.clientY);
      };

      const finish = (commit: boolean) => {
        const settled = rows !== null && to !== index;
        teardown();
        if (commit && settled) {
          onReorderRef.current(moveItem(idsRef.current, index, to));
        }
      };

      const onUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        finish(true);
      };
      const onCancel = () => finish(false);
      const onKey = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        finish(false);
      };
      // 触摸滚动默认是 passive 的，因此进行中的拖拽必须显式声明
      // 页面必须在手指下保持不动。
      const blockTouchScroll = (touchEvent: TouchEvent) => {
        if (rows) touchEvent.preventDefault();
      };

      function teardown() {
        rows = null;
        pressedRef.current = false;
        teardownRef.current = null;
        if (holdTimer !== null) window.clearTimeout(holdTimer);
        if (frame !== null) cancelAnimationFrame(frame);
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onCancel);
        document.removeEventListener("keydown", onKey);
        document.removeEventListener("touchmove", blockTouchScroll);
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        setView(null);
      }

      teardownRef.current = teardown;
      document.addEventListener("pointermove", onMove, { passive: false });
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onCancel);
      document.addEventListener("keydown", onKey);
      document.addEventListener("touchmove", blockTouchScroll, {
        passive: false,
      });

      if (touch) {
        holdTimer = window.setTimeout(() => {
          holdTimer = null;
          if (pressedRef.current) activate(startY);
        }, TOUCH_HOLD_MS);
      }
    },
    [disabled, scrollRef],
  );

  /** 拖拽的键盘等价操作，供不使用指针的人使用。 */
  const handleKeyDown = useCallback(
    (id: string) => (event: React.KeyboardEvent) => {
      if (disabled || !event.altKey) return;
      const step =
        event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      if (step === 0) return;
      const index = idsRef.current.indexOf(id);
      const next = index + step;
      if (index < 0 || next < 0 || next >= idsRef.current.length) return;
      event.preventDefault();
      event.stopPropagation();
      onReorderRef.current(moveItem(idsRef.current, index, next));
    },
    [disabled],
  );

  const handleClickCapture = useCallback((event: React.MouseEvent) => {
    if (!swallowClickRef.current) return;
    swallowClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const getRef = useCallback((id: string) => {
    const cached = refCallbacksRef.current.get(id);
    if (cached) return cached;
    const callback = (element: HTMLElement | null) => {
      if (element) elementsRef.current.set(id, element);
      else elementsRef.current.delete(id);
    };
    refCallbacksRef.current.set(id, callback);
    return callback;
  }, []);

  useEffect(() => () => teardownRef.current?.(), []);

  const getItemProps = useCallback(
    (id: string): DragItemProps => {
      const index = idsRef.current.indexOf(id);
      const dragging = view?.id === id;
      return {
        ref: getRef(id),
        onPointerDown: handlePointerDown(id),
        onClickCapture: handleClickCapture,
        onKeyDown: handleKeyDown(id),
        // 链接和图片原生可拖拽；一旦对导航行的按压开始移动，
        // 那种幽灵图片拖拽就会与本次拖拽竞争。
        onDragStartCapture: (event: React.DragEvent) => event.preventDefault(),
        style: {
          transform: shiftFor(view, index, dragging),
          transition:
            view && !dragging
              ? "transform 180ms cubic-bezier(0.2, 0, 0, 1)"
              : undefined,
          position: dragging ? "relative" : undefined,
          zIndex: dragging ? 30 : undefined,
          touchAction: dragging ? "none" : undefined,
        },
      };
    },
    [getRef, handleClickCapture, handleKeyDown, handlePointerDown, view],
  );

  return { draggingId: view?.id ?? null, getItemProps };
}

/**
 * 以滚动位置无法使其失效的坐标快照每行的几何信息，
 * 使拖拽中途的自动滚动不会移动放置目标。某一行缺失或未布局时返回 null——
 * 宁可没有拖拽，也不要错误的拖拽。
 */
function measureRows(
  ids: readonly string[],
  elements: ReadonlyMap<string, HTMLElement>,
  scrollTop: number,
): RowMetrics[] | null {
  const rows: RowMetrics[] = [];
  for (const id of ids) {
    const element = elements.get(id);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    if (box.height === 0) return null;
    rows.push({
      height: box.height,
      center: box.top + scrollTop + box.height / 2,
    });
  }
  return rows;
}

/**
 * 被拖拽行将落在哪里：当其前缘越过相邻行的中点时向外逐行推进。
 * 以拖拽前的几何信息为基准，这正是其他行动画时答案保持稳定的原因。
 *
 * 采用边缘对中点，而非中心对中心：使用中心时，把一行放到第一个槽位
 * 意味着必须把它拖到严格高于第一行中心的位置——若正好放在该行上，
 * 它会停在差一个槽位的地方。现在半行的移动就提交交换，
 * 这既符合视觉预期，也与所有其他可排序列表的行为一致。
 */
function resolveTarget(
  rows: readonly RowMetrics[],
  from: number,
  offset: number,
): number {
  const half = rows[from].height / 2;
  const leadingTop = rows[from].center - half + offset;
  const leadingBottom = rows[from].center + half + offset;
  let to = from;
  if (offset > 0) {
    while (to < rows.length - 1 && leadingBottom > rows[to + 1].center) to += 1;
  } else {
    while (to > 0 && leadingTop < rows[to - 1].center) to -= 1;
  }
  return to;
}

/** 滚动容器，并报告它是否真的移动了。 */
function scrollContainerBy(container: HTMLElement, delta: number): boolean {
  const before = container.scrollTop;
  container.scrollTop = before + delta;
  return container.scrollTop !== before;
}

/** 为被拖过的行让位时，其他行滑动多远。 */
function shiftFor(
  view: DragView | null,
  index: number,
  dragging: boolean,
): string | undefined {
  if (!view) return undefined;
  if (dragging) return `translateY(${view.offset}px)`;
  if (view.to > view.from && index > view.from && index <= view.to) {
    return `translateY(${-view.height}px)`;
  }
  if (view.to < view.from && index >= view.to && index < view.from) {
    return `translateY(${view.height}px)`;
  }
  return "translateY(0px)";
}

function edgeSpeed(depth: number): number {
  return Math.min(
    EDGE_MAX_SPEED,
    Math.max(2, (depth / EDGE_ZONE) * EDGE_MAX_SPEED),
  );
}
