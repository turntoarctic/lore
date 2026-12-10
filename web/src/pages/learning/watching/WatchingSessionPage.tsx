import LegacyWatchingSession from "@/widgets/reading/workspace/LegacyWatchingSession";
import { useParams } from "@/router/navigation";

/** 旧版观看会话页：动态段经路由桥接层获取。 */
export default function WatchingSessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  return <LegacyWatchingSession sessionId={sessionId} />;
}
