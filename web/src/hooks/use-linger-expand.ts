import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
} from "react";

/**
 * 折叠为图标的工具栏选择器（人设 / 模型）的展开状态。
 * 在悬停、聚焦或菜单打开时展开；离开或关闭时保持（LINGER）约 1.2 秒
 * 再折叠，让用户能看清（可能刚刚改变的）选择，而不是眼看着它猛地收起。
 *
 * ``pinned`` 完全不折叠：在输入框侧栏上，这些 chip 位于输入卡片之外，
 * 宽度不再稀缺，因此无需悬停选择也保持可读。折叠行为仍保留给那些
 * 仍把这些选择器放在拥挤一行中的界面。
 */
export function useLingerExpand(
  open: boolean,
  lingerMs = 1200,
  pinned = false,
) {
  const [hovered, setHovered] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const [lingering, setLingering] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  /**
   * 在折叠前把展开状态保持 ``lingerMs``。由鼠标离开自动触发；
   * 菜单的所有者也应在其关闭菜单的地方（选择 / 外部点击）调用它，
   * 使刚改变的标签保持片刻可读。
   */
  const linger = useCallback(() => {
    clearTimer();
    setLingering(true);
    timerRef.current = setTimeout(() => setLingering(false), lingerMs);
  }, [clearTimer, lingerMs]);

  useEffect(() => clearTimer, [clearTimer]);

  const onMouseEnter = useCallback(() => {
    clearTimer();
    setLingering(false);
    setHovered(true);
  }, [clearTimer]);

  const onMouseLeave = useCallback(() => {
    setHovered(false);
    linger();
  }, [linger]);

  return {
    expanded: pinned || hovered || keyboardFocused || open || lingering,
    linger,
    triggerProps: {
      onMouseEnter,
      onMouseLeave,
      onFocus: (event: FocusEvent<HTMLElement>) => {
        setKeyboardFocused(event.target.matches(":focus-visible"));
      },
      onBlur: () => {
        setKeyboardFocused(false);
        linger();
      },
    },
  };
}
