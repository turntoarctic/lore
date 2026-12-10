import { Link as ReactRouterLink, type LinkProps as ReactRouterLinkProps } from "react-router-dom";
import { resolveHref, type Href, type UrlObject } from "@/router/navigation";

/**
 * lore 全站链接组件。
 *
 * 跳转行为（replace、target、className、onClick 等）由 react-router 的 Link
 * 承接；`prefetch/scroll` 等预留 props 接收后丢弃，保证调用方 API 稳定。
 */

export type LoreLinkProps = Omit<ReactRouterLinkProps, "to" | "prefetch"> & {
  href: Href;
  prefetch?: boolean | null;
  scroll?: boolean;
};

export default function Link({
  href,
  replace,
  prefetch: _prefetch,
  scroll: _scroll,
  ...rest
}: LoreLinkProps) {
  return <ReactRouterLink to={resolveHref(href)} replace={replace} {...rest} />;
}

export type { Href, UrlObject };
