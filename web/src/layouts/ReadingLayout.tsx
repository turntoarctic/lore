import { GeogebraTabProvider } from "@/providers/GeogebraTabContext";
import { QuizFollowupProvider } from "@/providers/QuizFollowupContext";

/**
 * 阅读使用工作区级别的运行时。通过路由 / 会话选择来隔离其对话记录，
 * 无需再开第二个 WebSocket 或 store。
 */
export default function ReadingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <QuizFollowupProvider>
      <GeogebraTabProvider>{children}</GeogebraTabProvider>
    </QuizFollowupProvider>
  );
}
