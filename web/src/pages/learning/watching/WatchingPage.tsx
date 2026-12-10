import { redirect, useSearchParams } from "@/router/navigation";
import { READING_HOME } from "@/utils/learning-routes";

/** 观看入口页：把查询参数原样带回阅读工作台（渲染期重定向，
 *  RedirectSignal 由路由根部 errorElement 转 <Navigate>）。 */
export default function WatchingPage(): never {
  const incoming = useSearchParams();
  const query = new URLSearchParams();
  incoming.forEach((value, key) => query.set(key, value));
  redirect(READING_HOME + (query.size ? `?${query}` : ""));
}
