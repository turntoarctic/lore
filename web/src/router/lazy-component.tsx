import { lazy, Suspense, type ComponentType } from "react";

/**
 * 懒加载组件工厂。
 *
 * 把 `() => import("./X")` 这类 loader 包装成真正的路由级代码分割组件，
 * `loading` 选项用 Suspense fallback 承接。两组重载分别对应两种 loader
 * 写法，props 类型（P）都能从 loader 正确推断：
 * - `lazyComponent(() => import("./X"))`               → 取模块 default 导出
 * - `lazyComponent(() => import("./X").then(m => m.Y))` → loader 已解析出组件
 */

export type LazyComponentOptions = {
  /** 兼容保留：历史上用于关闭服务端渲染，单页应用下无效果。 */
  ssr?: boolean;
  loading?: ComponentType<{ isLoading?: boolean }>;
};

type AnyComponent = ComponentType<any>;

/**
 * 运行时判定一个值是否可作为 React 元素类型。
 *
 * 除了普通函数组件/类组件，还必须识别 memo / forwardRef / lazy 等
 * exotic 组件——它们是带 `$$typeof` 标记的**对象**而非函数
 * （例如 `memo(forwardRef(...))` 形式的默认导出）。模块命名空间对象
 * 没有 `$$typeof`，不会被误判。
 */
function asElementType(value: unknown): AnyComponent | null {
  if (typeof value === "function") return value as AnyComponent;
  if (
    typeof value === "object" &&
    value !== null &&
    "$$typeof" in (value as Record<string, unknown>)
  ) {
    return value as AnyComponent;
  }
  return null;
}

export function lazyComponent<P extends object>(
  loader: () => Promise<ComponentType<P>>,
  options?: LazyComponentOptions,
): ComponentType<P>;
export function lazyComponent<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
  options?: LazyComponentOptions,
): ComponentType<P>;
export function lazyComponent(
  loader: () => Promise<unknown>,
  options?: LazyComponentOptions,
): AnyComponent {
  const Lazy = lazy(async () => {
    const resolved = await loader();
    // .then(m => m.X) 直接给出组件（含 memo/forwardRef 等 exotic 形态）
    const direct = asElementType(resolved);
    if (direct) return { default: direct };
    // 常规 import() 命名空间：取 default 导出
    const def = (resolved as { default?: unknown } | null | undefined)?.default;
    const viaDefault = asElementType(def);
    if (viaDefault) return { default: viaDefault };
    throw new Error("lazyComponent: loader 解析结果不是组件");
  });

  if (options?.loading) {
    const Loading = options.loading;
    return function LazyComponentWithLoading(props: Record<string, unknown>) {
      return (
        <Suspense fallback={<Loading isLoading={true} />}>
          <Lazy {...props} />
        </Suspense>
      );
    };
  }
  return Lazy as AnyComponent;
}

export default lazyComponent;
