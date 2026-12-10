import type { StreamEvent } from '@/modules/chat/model/protocol'
import SubagentTabBody from './SubagentTabBody'

/** 咨询标签页：伙伴（partners）功能已下线，这里只渲染子代理咨询回放；
 *  历史会话中的伙伴咨询事件按通用子代理记录降级展示。 */
export default function ConsultationTabBody({
  tabEvents,
  sessionId,
}: {
  tabEvents: StreamEvent[]
  sessionId: string | null
}) {
  return <SubagentTabBody tabEvents={tabEvents} sessionId={sessionId} />
}
