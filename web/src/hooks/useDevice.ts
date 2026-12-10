import { useSyncExternalStore } from "react";

/* 用于布局分支的设备类别。
 *
 * 两个阈值刻意与 Tailwind 的 ``md``（768px）和 ``lg``（1024px）保持一致，
 * 使组件可以把响应式行为的*静态*部分用 CSS 表达
 * （``max-md:fixed``、``lg:flex-row``），把*有状态*部分用 JS 表达
 * （``useDevice()``），两者不会对当前激活的类别产生分歧。
 * 修改这里的数字就必须同时修改 Tailwind 屏幕。
 *
 *   mobile   < 768      手机，以及任何窄到 220px 侧栏会挤占内容列的宽度
 *   tablet   768—1023   iPad 竖屏：足够放下一个完整内容列加上界面元素，
 *                      但放不下并排面板
 *   desktop  >= 1024    iPad 横屏及以上：应用原本面向的布局
 */
export const DEVICE_BREAKPOINTS = {
  /** 低于此宽度时侧栏变为覆盖式抽屉。 */
  tablet: 768,
  /** 达到或超过此宽度时并排面板是可承受的。 */
  desktop: 1024,
} as const;

export type DeviceClass = "mobile" | "tablet" | "desktop";

export interface DeviceState {
  device: DeviceClass;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  /**
   * ``mobile || tablet``——"没有空间容纳第二列"的判断。大多数面板代码
   * 关心的是这个而不是确切的类别：低于 1024px 时，一个保留 400px 宽度的
   * 覆盖层下面已没有可覆盖的内容。
   */
  isCompact: boolean;
}

const MOBILE_QUERY = `(max-width: ${DEVICE_BREAKPOINTS.tablet - 1}px)`;
const DESKTOP_QUERY = `(min-width: ${DEVICE_BREAKPOINTS.desktop}px)`;

/* 整个应用为每个查询只创建一个 MediaQueryList。每个 `useDevice()` 调用方
   都订阅同一对对象，因此 N 个组件的成本是 2 个对象上的 N 个监听器，
   而不是 N 次 matchMedia 注册。惰性创建——模块作用域在服务端也会运行，
   那里 `window` 是 undefined。 */
let cachedQueries: [MediaQueryList, MediaQueryList] | null = null;

function queries(): [MediaQueryList, MediaQueryList] | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  if (!cachedQueries) {
    cachedQueries = [
      window.matchMedia(MOBILE_QUERY),
      window.matchMedia(DESKTOP_QUERY),
    ];
  }
  return cachedQueries;
}

function subscribe(onStoreChange: () => void): () => void {
  const qs = queries();
  if (!qs) return () => {};
  for (const q of qs) q.addEventListener("change", onStoreChange);
  return () => {
    for (const q of qs) q.removeEventListener("change", onStoreChange);
  };
}

function getSnapshot(): DeviceClass {
  const qs = queries();
  if (!qs) return "desktop";
  const [mobile, desktop] = qs;
  if (mobile.matches) return "mobile";
  return desktop.matches ? "desktop" : "tablet";
}

/* 服务端没有视口。渲染 desktop 外壳可保持 SSR 输出与今天完全一致，
   因此本 hook 可以在不改变任何一个服务端渲染字节的情况下逐步采用。

   这确实意味着在水合与首个快照之间，JS 会短暂地把手机当作 desktop。
   把纯粹的视觉分支留在 CSS 中（`max-md:`）——它在首次绘制时就是正确的——
   并把本 hook 留给本来就有状态的行为（抽屉是否打开、该面板是否可拖拽调宽），
   这些情况下水合前的值是不可观察的。 */
function getServerSnapshot(): DeviceClass {
  return "desktop";
}

/**
 * 当前设备类别，当视口跨越断点时重新渲染调用方。
 * CSS 与 JS 的分工见 `getServerSnapshot` 上的说明。
 */
export function useDevice(): DeviceState {
  const device = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  return {
    device,
    isMobile: device === "mobile",
    isTablet: device === "tablet",
    isDesktop: device === "desktop",
    isCompact: device !== "desktop",
  };
}
