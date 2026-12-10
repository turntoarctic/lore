import { type RefObject, useEffect, useRef } from "react";

/**
 * 在 *enabled* 期间，当 mousedown 落在 *ref* 之外时执行 *onOutside*。
 *
 * 四个输入框下拉组件原先各自原样携带这段 effect，并带有相同的 lint 抑制
 * （把各自的关闭处理函数排除在依赖之外）。这里改为把处理函数保存在 ref 中，
 * 因此监听器在每次打开时只挂载一次——这正是那些抑制所保证的行为。
 *
 * *also* 是一个额外视作内部节点的节点，用于通过 portal 渲染到
 * document.body 的菜单，使其不再是 *ref* 的后代。
 */
export function useOutsideClick(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  onOutside: () => void,
  also?: RefObject<HTMLElement | null>,
): void {
  const handlerRef = useRef(onOutside);
  const alsoRef = useRef(also);
  useEffect(() => {
    handlerRef.current = onOutside;
    alsoRef.current = also;
  });
  useEffect(() => {
    if (!enabled) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target)) return;
      if (alsoRef.current?.current?.contains(target)) return;
      // 尚无锚点：没有任何节点可视为内部，因此保持安静。
      if (!ref.current && !alsoRef.current?.current) return;
      handlerRef.current();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [enabled, ref]);
}
