import { useSearchParams } from "@/router/navigation";
import { Suspense } from "react";

import MemoryL1Workbench from "@/widgets/memory/MemoryL1Workbench";

type Surface =
  | "chat"
  | "notebook"
  | "quiz"
  | "kb"
  | "book"
  | "partner"
  | "cowriter";

const VALID_SURFACES: ReadonlySet<Surface> = new Set([
  "chat",
  "notebook",
  "quiz",
  "kb",
  "book",
  "partner",
  "cowriter",
]);

function isSurface(s: string | null): s is Surface {
  return s !== null && (VALID_SURFACES as ReadonlySet<string>).has(s);
}

function MemoryL1PageInner() {
  // 深链契约 —— memory 文档中渲染的任何脚注都链接到这里：
  // ``?ref=notebook:3a563e6f`` 或 ``?surface=notebook&ref=3a563e6f``。
  const params = useSearchParams();
  const rawRef = params.get("ref");
  const rawSurface = params.get("surface");

  let surface: Surface | undefined;
  let focusRef: string | undefined;

  if (rawRef) {
    if (rawRef.includes(":")) {
      const [pfx, rest] = rawRef.split(":", 2);
      if (isSurface(pfx)) {
        surface = pfx;
        focusRef = `${pfx}:${rest}`;
      }
    } else if (isSurface(rawSurface)) {
      surface = rawSurface;
      focusRef = `${rawSurface}:${rawRef}`;
    }
  } else if (isSurface(rawSurface)) {
    surface = rawSurface;
  }

  return (
    <MemoryL1Workbench initialSurface={surface} initialFocusRef={focusRef} />
  );
}

export default function MemoryL1Page() {
  // 在 app-router 客户端页面中，useSearchParams 需要 Suspense 边界。
  return (
    <Suspense fallback={<MemoryL1Workbench />}>
      <MemoryL1PageInner />
    </Suspense>
  );
}
