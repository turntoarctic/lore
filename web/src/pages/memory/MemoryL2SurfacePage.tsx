import { notFound, useParams, useSearchParams } from "@/router/navigation";
import { Suspense } from "react";

import MemoryWorkbench from "@/widgets/memory/MemoryWorkbench";

const SURFACES = [
  "chat",
  "notebook",
  "quiz",
  "kb",
  "book",
  "partner",
  "cowriter",
];

function L2WorkbenchInner() {
  // ``?focus=m_xxx`` 是解析页使用的深链契约：用户点击 L3 脚注后，
  // 将匹配的条目滚动到可视区域并高亮闪烁。
  const params = useParams<{ surface: string }>();
  const search = useSearchParams();
  const surface = params?.surface;
  if (!surface || !SURFACES.includes(surface)) {
    notFound();
  }
  const focus = search.get("focus") || undefined;
  return (
    <MemoryWorkbench layer="L2" initialKey={surface} initialFocus={focus} />
  );
}

export default function MemoryL2SurfacePage() {
  return (
    <Suspense fallback={null}>
      <L2WorkbenchInner />
    </Suspense>
  );
}
