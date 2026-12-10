/** 提供会话已引用文件的同源路由。 */
export function isChatFileLink(href: string): boolean {
  if (!href.startsWith('/files/') || /[\\\r\n\t]/.test(href)) return false
  const { pathname } = new URL(href, 'http://deeptutor.local')
  return /^\/files\/(?:workspace-items\/ws_[a-f\d]{32}\/wsi_[a-f\d]{32}|(?:outputs|attachments)\/.+)$/.test(
    pathname
  )
}

/** 把粘贴的同源文件 URL 映射回聊天查看器使用的路由。 */
export function chatFilePath(href: string, origin?: string): string | undefined {
  if (isChatFileLink(href)) return href
  if (!origin || !/^https?:\/\//i.test(href) || /[\\\r\n\t]/.test(href)) return

  try {
    const url = new URL(href)
    if (url.origin !== origin || url.username || url.password) return
    const path = url.pathname + url.search + url.hash
    return isChatFileLink(path) ? path : undefined
  } catch {
    return undefined
  }
}

/** 已发布的课程页面在课程沙箱中渲染模型撰写的脚本。 */
export function isChatVideoLessonLink(href: string): boolean {
  if (!isChatFileLink(href)) return false
  const { pathname } = new URL(href, 'http://deeptutor.local')
  return /^\/files\/outputs\/(?:[^/]+\/)*video_lesson\/(?:[^/]+\/)*[^/]+\.html$/.test(pathname)
}
