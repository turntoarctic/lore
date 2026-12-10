// 面向 Co-Writer 文档变更的轻量客户端事件总线。
//
// `CoWriterRecent`（侧边栏）和主页列表需要在应用任何位置创建、更新
//（自动保存）或删除文档时刷新。这里避免使用完整的 Context provider，
// 因为侧边栏位于工作区外壳层级，而变更发生在不同的路由中。

const EVENT_NAME = "co-writer:changed";

type Listener = () => void;

function getTarget(): EventTarget | null {
  if (typeof window === "undefined") return null;
  return window;
}

export function notifyCoWriterChanged(): void {
  const target = getTarget();
  if (!target) return;
  target.dispatchEvent(new Event(EVENT_NAME));
}

export function subscribeCoWriterChanges(listener: Listener): () => void {
  const target = getTarget();
  if (!target) return () => {};
  target.addEventListener(EVENT_NAME, listener);
  return () => target.removeEventListener(EVENT_NAME, listener);
}
