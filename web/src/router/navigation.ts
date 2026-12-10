import {
  useLocation,
  useNavigate,
  useParams as useReactRouterParams,
  useSearchParams as useReactRouterSearchParams,
} from "react-router-dom";

/**
 * lore 全站导航桥接层。
 *
 * 统一收敛页面里的路由操作：命令式跳转（useRouter）、当前路径（usePathname）、
 * 查询串（useSearchParams）、动态段（useParams）以及渲染期重定向/404。
 * 底层实现是 react-router，页面代码不直接依赖 react-router 的 API 形状，
 * 便于后续整体替换路由实现或加统一埋点。
 */

/** redirect() 抛出的控制流信号；由路由根部 errorElement 转 <Navigate>。 */
export class RedirectSignal extends Error {
  readonly url: string;

  constructor(url: string) {
    super(`REDIRECT;${url}`);
    this.name = "RedirectSignal";
    this.url = url;
  }
}

/** notFound() 抛出的控制流信号；由路由根部 errorElement 渲染 404。 */
export class NotFoundSignal extends Error {
  constructor() {
    super("NOT_FOUND");
    this.name = "NotFoundSignal";
  }
}

/** 结构化跳转目标：路径 + 查询串/参数对象。 */
export type UrlObject = {
  pathname?: string;
  search?: string;
  hash?: string;
  query?: string | Record<string, string | number | readonly string[] | undefined>;
};

export type Href = string | UrlObject;

/** 把 Href（string | UrlObject）规整成 react-router 的 to 字符串。 */
export function resolveHref(href: Href): string {
  if (typeof href === "string") return href;
  let out = href.pathname ?? "";
  if (typeof href.query === "string") {
    out += href.query.startsWith("?") || href.query === "" ? href.query : `?${href.query}`;
  } else if (href.query) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(href.query)) {
      if (value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) qs.append(key, String(item));
    }
    const encoded = qs.toString();
    out += encoded ? (out.includes("?") ? "&" : "?") + encoded : "";
  } else if (href.search) {
    out += href.search;
  }
  if (href.hash) out += href.hash;
  return out;
}

/** 命令式导航：push / replace / back / forward；prefetch、refresh 为预留空实现。 */
export function useRouter() {
  const navigate = useNavigate();
  return {
    push(href: Href, _options?: { scroll?: boolean }) {
      navigate(resolveHref(href));
    },
    replace(href: Href, _options?: { scroll?: boolean }) {
      navigate(resolveHref(href), { replace: true });
    },
    prefetch(_href: Href) {
      /* 预取无对应实现，空操作。 */
    },
    back() {
      navigate(-1);
    },
    forward() {
      navigate(1);
    },
    refresh() {
      /* 单页应用无服务端重取语义，空操作。 */
    },
  };
}

export function usePathname(): string {
  return useLocation().pathname;
}

/** 解包成单个 URLSearchParams（调用方只读）。 */
export function useSearchParams(): URLSearchParams {
  const [searchParams] = useReactRouterSearchParams();
  return searchParams;
}

/** 动态段在本项目里都是单值段；泛型形态支持 useParams<{ id: string }>()。 */
export function useParams<T = Record<string, string>>(): T {
  return useReactRouterParams() as unknown as T;
}

/** 渲染期中止当前页面并跳转；errorElement 捕获 RedirectSignal 后转 <Navigate>。 */
export function redirect(url: string, _type?: "replace" | "push"): never {
  throw new RedirectSignal(url);
}

export function notFound(): never {
  throw new NotFoundSignal();
}
