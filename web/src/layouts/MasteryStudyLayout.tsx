import { GeogebraTabProvider } from '@/providers/GeogebraTabContext'
import { QuizFollowupProvider } from '@/providers/QuizFollowupContext'

/** 聊天与阅读状态从工作区布局继承。 */
export default function MasteryStudyLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <QuizFollowupProvider>
      <GeogebraTabProvider>{children}</GeogebraTabProvider>
    </QuizFollowupProvider>
  )
}
