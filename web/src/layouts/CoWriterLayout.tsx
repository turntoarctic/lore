import { GeogebraTabProvider } from "@/providers/GeogebraTabContext";
import { QuizFollowupProvider } from "@/providers/QuizFollowupContext";

/**
 * Dito（笔记页的伙伴）是对话式界面，运行在工作区级别的聊天运行时中，
 * 因此它需要与阅读伙伴从其布局中获得的一样的查看器供应商
 * （测验追问、GeoGebra 标签页）。
 */
export default function CoWriterLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <QuizFollowupProvider>
      <GeogebraTabProvider>{children}</GeogebraTabProvider>
    </QuizFollowupProvider>
  );
}
