import {
  animate,
  useMotionValue,
  useReducedMotion,
  type AnimationPlaybackControls,
} from "framer-motion";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { browserStorage } from "@/core/storage";

/**
 * 输入框下方的图层是否被折叠收起。每个输入框共享一份浏览器本地偏好：
 * 收起托盘是一种习惯，而不是每个页面都要重新做的选择。
 */
const FOLD_KEY = "lore.composer-tray";
const FOLD_EVENT = "lore:composer-tray";

function readFolded(): boolean {
  return typeof window !== "undefined" && browserStorage.readRaw("local", FOLD_KEY) === "folded";
}

function writeFolded(folded: boolean): void {
  if (readFolded() === folded) return;
  browserStorage.writeRaw("local", FOLD_KEY, folded ? "folded" : "open");
  window.dispatchEvent(new Event(FOLD_EVENT));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === FOLD_KEY) onChange();
  };
  window.addEventListener(FOLD_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(FOLD_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** 超过这个像素数按压算拖动；不足则算点击。 */
const SLOP = 4;
/** 越过任一端后面板还能跟随多远，阻力逐渐增大。 */
const STRETCH = 12;
/** 释放速度计入落点位置的秒数，让轻弹也有分量。 */
const THROW = 0.12;
const SPRING = { type: "spring", stiffness: 560, damping: 42, restDelta: 0.001, restSpeed: 0.02 } as const;

/** 橡皮筋效果：越过端点越远，每像素的位移越小。 */
function resist(overshoot: number): number {
  return (1 - 1 / ((overshoot * 0.55) / STRETCH + 1)) * STRETCH;
}

/** 面板折叠时上移的距离，由样式表设定。 */
function travelOf(element: HTMLElement): number {
  return parseFloat(getComputedStyle(element).getPropertyValue("--dt-tray-travel")) || 1;
}

interface Drag {
  startY: number;
  /** 拿起时面板所在的位置，包括飞行途中。 */
  from: number;
  travel: number;
  moved: boolean;
}

/**
 * 通过握把把托盘折叠到输入框后方。
 *
 * `reveal` 从 0（只露出边缘）到 1（展开），通过 `--dt-tray-reveal`
 * 驱动样式表；布局盒从不改变，因此面板移动时输入框周围
 * 什么都不动。面板跟随指针，越过任一端时稍微拉伸，
 * 释放时弹向被甩向的那一端。点击握把或折叠边缘的任何位置，
 * 一步完成同样的动作。
 *
 * `summoned` 是从其他地方（`/persona`）打开的托盘列表：
 * 面板为它展开，关闭时收回，不触碰偏好设置。
 */
export function useTrayFold(summoned: boolean) {
  const folded = useSyncExternalStore(subscribe, readFolded, () => false);
  const away = folded && !summoned;
  const reveal = useMotionValue(away ? 0 : 1);
  const reduced = useReducedMotion();
  const drag = useRef<Drag | null>(null);
  const flight = useRef<{ target: number; controls: AnimationPlaybackControls } | null>(null);
  const swallowClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  const glide = useCallback(
    (target: 0 | 1, velocity = 0) => {
      flight.current?.controls.stop();
      const controls = animate(reveal, target, reduced ? { duration: 0 } : { ...SPRING, velocity });
      flight.current = { target, controls };
      void controls.then(() => {
        if (flight.current?.controls === controls) flight.current = null;
      });
    },
    [reduced, reveal],
  );

  const settle = useCallback(
    (open: boolean, velocity = 0) => {
      glide(open ? 1 : 0, velocity);
      writeFolded(!open);
    },
    [glide],
  );

  // 这里做出的改变已经在飞行中。来自其他地方的变化——另一个
  // 输入框、另一个标签页、水合后采纳的存储值——只是面板
  // 所在的位置；只有召唤才值得关注。
  const lastSummoned = useRef(summoned);
  useEffect(() => {
    const target = away ? 0 : 1;
    const summonChanged = lastSummoned.current !== summoned;
    lastSummoned.current = summoned;
    if (drag.current?.moved || flight.current?.target === target) return;
    if (summonChanged) {
      glide(target);
      return;
    }
    flight.current?.controls.stop();
    flight.current = null;
    reveal.jump(target);
  }, [away, glide, reveal, summoned]);

  // 按压在窗口上跟随，而不是在面板上：折叠边缘只有 11px 高，
  // 拉动的最初几个像素就已经离开它，而且在任何地方的释放
  // ——包括窗口之外——都必须结束这次按压。
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    swallowClick.current = false;
    if (event.button !== 0) return;
    // 托盘自身的控件保留其点击；面板其余部分都是握把。
    if (!away && (event.target as Element).closest(".dt-tray-menu")) return;
    release.current?.();
    const sheet = event.currentTarget;
    const pointer = event.pointerId;
    const current: Drag = { startY: event.clientY, from: reveal.get(), travel: travelOf(sheet), moved: false };
    drag.current = current;

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointer) return;
      if (!current.moved) {
        const dy = move.clientY - current.startY;
        if (Math.abs(dy) < SLOP) return;
        current.moved = true;
        // 从死区末端开始计数，拿起时不会跳动。
        current.startY += Math.sign(dy) * SLOP;
        flight.current?.controls.stop();
        flight.current = null;
        try {
          // 从此刻起由面板捕获指针：用它自己的光标，其他地方不再悬停。
          sheet.setPointerCapture(pointer);
        } catch {
          // 已经消失的指针会拒绝捕获；窗口仍能听到它。
        }
        setDragging(true);
      }
      move.preventDefault();
      const span = current.travel;
      const px = current.from * span + (move.clientY - current.startY);
      reveal.set((px > span ? span + resist(px - span) : px < 0 ? -resist(-px) : px) / span);
    };
    const onEnd = (end: PointerEvent) => {
      if (end.pointerId !== pointer) return;
      release.current?.();
      if (!current.moved) return;
      // 结束拖动的这次点击不是第二个手势。
      swallowClick.current = true;
      setDragging(false);
      const velocity = end.type === "pointerup" ? reveal.getVelocity() : 0;
      settle(reveal.get() + velocity * THROW >= 0.5, velocity);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    release.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      release.current = null;
      if (drag.current === current) drag.current = null;
    };
  };

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    const target = event.target as Element;
    if (target.closest(".dt-tray-grip") || (away && !target.closest(".dt-tray-menu"))) settle(away);
  };

  const onGripKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const open = event.key === "ArrowDown" ? true : event.key === "ArrowUp" ? false : null;
    if (open === null || open === !away) return;
    event.preventDefault();
    settle(open);
  };

  return {
    away,
    dragging,
    reveal,
    onGripKeyDown,
    sheet: { onPointerDown, onClick },
  };
}
