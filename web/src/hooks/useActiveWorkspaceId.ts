import { useSearchParams } from "@/router/navigation"
import { activeWorkspaceId, workspaceIdOf } from '@/utils/workspace-scope'

/** 渲染时本标签页所在的工作区：取 URL 中的，否则取它停留的那个。 */
export function useActiveWorkspaceId(): string {
  return workspaceIdOf(useSearchParams()) ?? activeWorkspaceId()
}
