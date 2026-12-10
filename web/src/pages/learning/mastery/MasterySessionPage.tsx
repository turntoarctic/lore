import { useParams } from "@/router/navigation";

import { MasteryStudy } from "@/widgets/space/learning/MasteryStudy";

export default function MasterySessionPage() {
  const params = useParams<{ pathId: string; sessionId: string }>();

  return (
    <MasteryStudy
      pathId={String(params.pathId || "")}
      routeSessionId={String(params.sessionId || "")}
    />
  );
}
