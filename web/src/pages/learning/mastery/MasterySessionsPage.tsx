import { useParams, useSearchParams } from "@/router/navigation";

import { MasteryStudy } from "@/widgets/space/learning/MasteryStudy";
import { normalizeMasteryMode } from "@/utils/mastery-mode";

export default function MasterySessionsPage() {
  const params = useParams<{ pathId: string }>();
  const search = useSearchParams();
  // 仅当本路由打开一个*新*会话时才会用到；已有会话
  // 自带它打开时的 kind。
  const requestedMode = normalizeMasteryMode(search.get("mode"));

  return (
    <MasteryStudy
      pathId={String(params.pathId || "")}
      requestedMode={requestedMode}
    />
  );
}
