import { useSyncExternalStore } from "react";
import {
  DEFAULT_UI_LAYOUT,
  UI_LAYOUT_EVENT,
  UI_LAYOUT_STORAGE_KEY,
  applyUiLayoutToDocument,
  readStoredUiLayout,
  type UiLayout,
} from "@/utils/ui-layout";

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== UI_LAYOUT_STORAGE_KEY) return;
    // 另一个标签页切换了布局；让本标签页的 <html> token 保持同步。
    applyUiLayoutToDocument(readStoredUiLayout());
    onChange();
  };
  window.addEventListener(UI_LAYOUT_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(UI_LAYOUT_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** 当前生效的 UI 布局。SSR 与水合先渲染默认值，随后采用实际值。 */
export function useUiLayout(): UiLayout {
  return useSyncExternalStore(subscribe, readStoredUiLayout, () => DEFAULT_UI_LAYOUT);
}
