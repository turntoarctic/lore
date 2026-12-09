/** Port of DeepTutor's useSidebarResize: pointer drag on the right edge,
 *  width persisted per storage key, arrow keys on the handle (a11y). */
import { useCallback, useEffect, useRef, useState } from "react";

const MIN = 220;
const MAX_VIEWPORT_SHARE = 0.45;
const STEP = 24;

interface ResizeState {
  width: number;
  resizing: boolean;
  min: number;
  max: number;
  handleProps: Record<string, unknown>;
}

export function useSidebarResize(
  disabled: boolean,
  initialWidth = 272,
  storageKey?: string,
): ResizeState {
  const max = Math.max(MIN + 40, Math.floor(window.innerWidth * MAX_VIEWPORT_SHARE));
  const [width, setWidth] = useState(() => {
    if (storageKey) {
      const stored = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(stored) && stored >= MIN && stored <= 800) return stored;
    }
    return initialWidth;
  });
  const [resizing, setResizing] = useState(false);
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);

  const clamp = useCallback(
    (value: number) => {
      const ceiling = Math.max(MIN + 40, Math.floor(window.innerWidth * MAX_VIEWPORT_SHARE));
      return Math.min(Math.max(MIN, value), ceiling);
    },
    [],
  );

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      if (!dragState.current) return;
      const delta = event.clientX - dragState.current.startX;
      setWidth(clamp(dragState.current.startWidth + delta));
    };
    const finish = () => {
      setResizing(false);
      dragState.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
    };
  }, [resizing, clamp]);

  useEffect(() => {
    if (!storageKey || disabled) return;
    localStorage.setItem(storageKey, String(width));
  }, [width, storageKey, disabled]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (disabled || event.button !== 0) return;
      dragState.current = { startX: event.clientX, startWidth: width };
      setResizing(true);
    },
    [disabled, width],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (disabled) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setWidth((value) => clamp(value - STEP));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setWidth((value) => clamp(value + STEP));
      }
    },
    [disabled, clamp],
  );

  return {
    width,
    resizing,
    min: MIN,
    max,
    handleProps: { onPointerDown, onKeyDown },
  };
}