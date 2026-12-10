import { notFound, useParams, useSearchParams } from "@/router/navigation";
import { Suspense } from "react";

import MemoryWorkbench from "@/widgets/memory/MemoryWorkbench";

const SLOTS = ["recent", "profile", "scope"];

function L3WorkbenchInner() {
  const params = useParams<{ slot: string }>();
  const search = useSearchParams();
  const slot = params?.slot;
  if (!slot || !SLOTS.includes(slot)) {
    notFound();
  }
  // L3 文档目前不会直接呈现 ?focus 目标 —— 但仍保留该参数的传递
  // 以保持对称（这样未来解析器跳转到 L3 条目时无需再打补丁）。
  const focus = search.get("focus") || undefined;
  return <MemoryWorkbench layer="L3" initialKey={slot} initialFocus={focus} />;
}

export default function MemoryL3SlotPage() {
  return (
    <Suspense fallback={null}>
      <L3WorkbenchInner />
    </Suspense>
  );
}
