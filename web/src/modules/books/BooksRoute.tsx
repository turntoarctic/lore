import { Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useParams, useRouter, useSearchParams } from "@/router/navigation"
import { ArrowLeft, ListTree, Loader2, MessageSquare } from 'lucide-react'
import { notify } from '@/utils/notifications'
import { randomUuid } from '@/utils/random-uuid'
import { learningLibrary } from '@/utils/learning-library'
import { useCreateRequest, requestedLearningCreation } from '@/widgets/learning/create-request'
import { bookRoute } from "@/utils/learning-routes";
import { useTranslation } from 'react-i18next'

import { BookApiError, bookApi, type BookWsEvent } from '@/utils/book-api'
import { bookErrorMessage } from '@/utils/book-errors'
import type {
  Block,
  BlockType,
  Book,
  BookDepth,
  BookDetail,
  BookProposal,
  GenerationTiming,
  Page,
  Spine,
  LearningCapture,
} from '@/utils/book-types'
import { RESET_BOOK_PROGRESS, emptyBookProgress, reduceBookEvent } from '@/utils/book-progress'
import { bookEventKind, bookEventPageId, useBookStream } from '@/utils/use-book-stream'

import BookChatPanel from './components/BookChatPanel'
import BookStructureEditor from './components/BookStructureEditor'
import BookCreator from './components/BookCreator'
import BookHealthBanner from './components/BookHealthBanner'
import BookLibrary from './components/BookLibrary'
import BookPausedBanner from './components/BookPausedBanner'
import BookGenerationActivity from './components/BookGenerationActivity'
import BookSidebar from './components/BookSidebar'
import { BookCrumb } from '@/widgets/layout/instance-crumbs'
import PageReader from './components/PageReader'
import LearningCapturePanel from './components/LearningCapturePanel'
import SpineEditor from './components/SpineEditor'
import type { QuizAttemptArgs } from './components/blocks/QuizBlock'

/**
 * 当前屏幕上的界面。
 *
 * `opening` 是路由在数据存在之前就能断言的唯一界面：深层图书 URL 不是书库，
 * 而在拉取期间默认为 `list` 会先绘制（仍为空的）书库，数据到达后再跳转到
 * 图书——直接链接或刷新看起来就像路由错误（#1440）。
 */
type View = 'list' | 'opening' | 'creator' | 'spine' | 'reader'

// 编译期间块会一个个到达。把一阵爆发合并为单次拉取，
// 使正在生成的页面不必为每个块发一次请求，同时对正在观看的读者
// 依然感觉即时。
const PAGE_REFRESH_DEBOUNCE_MS = 250

// 图书级事件也以爆发的形式到达——多个阶段一起完成，或订阅者（重新）连接时
// 重放整段近期历史。一阵爆发应该只花费一次刷新，而不是每个事件一次。
const BOOK_REFRESH_DEBOUNCE_MS = 300

/** 以摘要形式拉取的页面其块已被剥离；读取前先水合。 */
function needsHydration(page: Page | null): boolean {
  return !!page && page.blocks.length === 0 && (page.block_count ?? 0) > 0
}

/** 只改变单个章节的事件——仅重新拉取该页。 */
const PAGE_SCOPED_EVENTS = new Set([
  'page_planned',
  'page_compile_started',
  'block_ready',
  'block_error',
  'page_compiled',
])

/** 改变图书本身的事件——章节列表、状态，或两者。 */
const BOOK_SCOPED_EVENTS = new Set([
  'spine_ready',
  'overview_ready',
  'book_ready',
  'compilation_paused',
])

export default function BookPage() {
  // 为书库及其资源路由保留一个加载边界。
  return (
    <Suspense
      fallback={
        <div className="flex h-full w-full items-center justify-center text-[var(--muted-foreground)]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> <BookLoadingText />
        </div>
      }
    >
      <BookPageInner />
    </Suspense>
  )
}

function BookLoadingText() {
  const { t } = useTranslation()
  return <>{t('Loading…')}</>
}

function BookPageInner() {
  const { t } = useTranslation()
  const router = useRouter()
  const routeParams = useParams<{ bookId?: string; pageId?: string }>()
  const requestedBookId = routeParams.bookId?.trim() || null
  const requestedPageId = routeParams.pageId?.trim() || null
  // 从侧栏打开的会话会落在其页面上并打开聊天。
  const requestedChatId = useSearchParams().get('chat')?.trim() || null
  const [books, setBooks] = useState<Book[]>([])
  const [canCreateBook, setCanCreateBook] = useState(true)
  const [loadingBooks, setLoadingBooks] = useState(true)
  const [booksError, setBooksError] = useState<string | null>(null)
  const [view, setView] = useState<View>(requestedBookId ? 'opening' : requestedLearningCreation() ? 'creator' : 'list')

  const [structureOpen, setStructureOpen] = useState(false)
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const selectionRequestRef = useRef(0)
  const [detail, setDetail] = useState<BookDetail | null>(null)
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null)

  // 创建器阶段的状态
  const [creating, setCreating] = useState(false)
  const [confirmingProposal, setConfirmingProposal] = useState(false)
  const [pendingProposal, setPendingProposal] = useState<BookProposal | null>(null)
  const [pendingBook, setPendingBook] = useState<Book | null>(null)

  // 骨架阶段的状态
  const [confirmingSpine, setConfirmingSpine] = useState(false)

  // 页面编译状态
  const [compilingPageId, setCompilingPageId] = useState<string | null>(null)

  // 阶段 3 状态
  const [pendingDeepDiveTopic, setPendingDeepDiveTopic] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState(Boolean(requestedChatId))
  const [shownChatId, setShownChatId] = useState(requestedChatId)
  // 低于 `lg` 时章节栏变为模态抽屉；高于它时保持内联。
  const [chaptersOpen, setChaptersOpen] = useState(false)
  const chaptersButtonRef = useRef<HTMLButtonElement | null>(null)
  if (shownChatId !== requestedChatId) {
    setShownChatId(requestedChatId)
    if (requestedChatId) setChatOpen(true)
  }
  const [rebuildingBook, setRebuildingBook] = useState(false)
  const [resumingBook, setResumingBook] = useState(false)
  const [pausingBook, setPausingBook] = useState(false)
  const [supplementingBlockId, setSupplementingBlockId] = useState<string | null>(null)
  const [learningCaptures, setLearningCaptures] = useState<LearningCapture[]>([])
  const [loadingLearningCaptures, setLoadingLearningCaptures] = useState(false)

  const closeChapters = useCallback(() => {
    setChaptersOpen(false)
    window.requestAnimationFrame(() => chaptersButtonRef.current?.focus())
  }, [])

  useEffect(() => {
    if (!chaptersOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeChapters()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [chaptersOpen, closeChapters])

  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)')
    const onChange = () => {
      if (wide.matches) setChaptersOpen(false)
    }
    wide.addEventListener('change', onChange)
    return () => wide.removeEventListener('change', onChange)
  }, [])

  // 阶段 5 —— 实时 BookEngine 进度时间线状态。
  const [progress, dispatchProgress] = useReducer(reduceBookEvent, null, emptyBookProgress)

  /**
   * 服务端最后确认的修订号，保存在 ref 中。
   *
   * 渲染时的 `detail` 是一份快照，而这批变更中有两个会在同一个事件处理器里
   * 背靠背触发：`handleConfirmSpine` 先认领一个修订号，然后立即要求引擎
   * 编译第一章。两条语句之间不可能有状态更新落地，因此那次编译带着
   * *确认之前*的修订号发出去并返回 409——"图书已被其他协作者更新"，
   * 发生在个人图书上，发生在每一本图书上，是生成过程说的第一句话。
   */
  const revisionRef = useRef<number | undefined>(undefined)
  const pendingQuizSubmissions = useRef(new Map<string, { answer: string; id: string }>())

  // ── 数据加载 ───────────────────────────────────────────────────────

  /** 执行一个变更操作，把失败呈现出来而不是吞掉。 */
  const guard = useCallback(
    async (action: string, run: () => Promise<void>): Promise<void> => {
      try {
        await run()
      } catch (err) {
        if (err instanceof BookApiError && err.status === 409 && selectedBookId) {
          try {
            const latest = await bookApi.get(selectedBookId, {
              includeBlocks: false,
            })
            revisionRef.current = latest.book.revision
            setDetail(latest)
          } catch {
            // 保留原有的冲突作为可操作的错误。
          }
        }
        const reason = bookErrorMessage(err, t)
        notify(t('{{action}} failed: {{reason}}', { action, reason }), {
          tone: 'error',
          durationMs: 8000,
        })
        console.error(`${action} failed:`, err)
      }
    },
    [selectedBookId, t]
  )

  const refreshBooks = useCallback(async () => {
    setLoadingBooks(true)
    try {
      const data = await learningLibrary<Book>('books')
      setBooks(data.items)
      setCanCreateBook(data.can_create)
      setBooksError(null)
    } catch {
      setBooksError(t('Failed to load books'))
    } finally {
      setLoadingBooks(false)
    }
  }, [t])

  /**
   * 加载图书但不加载其块内容。
   *
   * 只有正在阅读的页面需要它的块；为绘制侧栏而拉取每页渲染后的内容，
   * 意味着一本多章节图书每次刷新要付出数百 KB。`hydratePage`
   * 只填充重要的那一页。
   */
  const loadBookDetail = useCallback(async (id: string, shouldApply: () => boolean = () => true) => {
    const data = await bookApi.get(id, { includeBlocks: false })
    if (shouldApply()) {
      revisionRef.current = data.book.revision
      setDetail(data)
    }
    return data
  }, [])

  /** 原地替换一页，图书其余部分不受影响。 */
  const mergePage = useCallback((page: Page, generation?: GenerationTiming | null) => {
    setDetail(current => {
      if (!current || current.book.id !== page.book_id) return current
      const index = current.pages.findIndex(p => p.id === page.id)
      if (index < 0) return current
      const pages = [...current.pages]
      pages[index] = page
      return {
        ...current,
        pages,
        generation: generation && current.generation
          ? { ...current.generation, ...generation }
          : current.generation,
      }
    })
  }, [])

  const applyBookRevision = useCallback((revision: number) => {
    revisionRef.current = revision
    setDetail(current => (current ? { ...current, book: { ...current.book, revision } } : current))
  }, [])

  const hydratePage = useCallback(
    async (pageId: string) => {
      if (!selectedBookId) return
      try {
        const { page, generation } = await bookApi.getPage(selectedBookId, pageId)
        mergePage(page, generation)
      } catch (err) {
        console.error('hydratePage failed:', err)
      }
    },
    [selectedBookId, mergePage]
  )

  const refreshLearningCaptures = useCallback(
    async (bookId: string) => {
      setLoadingLearningCaptures(true)
      try {
        const { captures } = await bookApi.listLearningCaptures(bookId)
        setLearningCaptures(captures)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        notify(t('Could not load learning captures: {{message}}', { message: msg }), {
          tone: 'error',
          durationMs: 6000,
        })
        setLearningCaptures([])
      } finally {
        setLoadingLearningCaptures(false)
      }
    },
    [t]
  )

  // 按页面分别防抖，于是一阵块事件只花费一次拉取。
  const pageRefreshTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const schedulePageRefresh = useCallback(
    (pageId: string) => {
      const timers = pageRefreshTimers.current
      const pending = timers.get(pageId)
      if (pending) clearTimeout(pending)
      timers.set(
        pageId,
        setTimeout(() => {
          timers.delete(pageId)
          void hydratePage(pageId)
        }, PAGE_REFRESH_DEBOUNCE_MS)
      )
    },
    [hydratePage]
  )

  const bookRefreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scheduleBookRefresh = useCallback(() => {
    if (bookRefreshTimer.current) clearTimeout(bookRefreshTimer.current)
    bookRefreshTimer.current = setTimeout(() => {
      bookRefreshTimer.current = undefined
      if (selectedBookId) void loadBookDetail(selectedBookId)
      void refreshBooks()
    }, BOOK_REFRESH_DEBOUNCE_MS)
  }, [selectedBookId, loadBookDetail, refreshBooks])

  useEffect(() => {
    const timers = pageRefreshTimers.current
    return () => {
      timers.forEach(timer => clearTimeout(timer))
      timers.clear()
      if (bookRefreshTimer.current) clearTimeout(bookRefreshTimer.current)
    }
  }, [])

  useEffect(() => {
    void refreshBooks()
  }, [refreshBooks])

  // 生成时间线描述一本图书的运行。当读者切换到另一本书时清除它，
  // 否则上一本书的阶段会停留在屏幕上。
  useEffect(() => {
    dispatchProgress(RESET_BOOK_PROGRESS)
  }, [selectedBookId])

  // ── 实时事件处理 ──────────────────────────────────────────────────

  const handleBookEvent = useCallback(
    (event: BookWsEvent) => {
      dispatchProgress(event)

      const kind = bookEventKind(event)
      const pageId = bookEventPageId(event)

      // 页面级：只重新拉取那一章。在每个块上都重新拉取整本书，
      // 是这个界面做过的最昂贵的事。
      if (pageId && PAGE_SCOPED_EVENTS.has(kind)) {
        schedulePageRefresh(pageId)
        return
      }

      // 图书级：章节列表或图书自身状态发生了变化。
      if (BOOK_SCOPED_EVENTS.has(kind)) {
        scheduleBookRefresh()
      }

      // 这里刻意不弹 toast：`compilation_paused` 会重放给每个新订阅者，
      // 因此一本暂停过又恢复的书会在每次重连时弹出过期警告。
      // 暂停是持久状态，BookPausedBanner 从 `book.status` 渲染它，
      // 而上面的刷新刚刚把它更新到了最新。
    },
    [scheduleBookRefresh, schedulePageRefresh]
  )

  // 每本打开的图书一条连接，与任何在途操作无关——
  // 后台编译会在发起它的调用之后长时间持续推送。
  useBookStream(selectedBookId, handleBookEvent)

  // 构思在图书存在之前运行，因此没有自己的流可订阅；
  // 这些事件经由创建 socket 到达。
  const handleCreationEvent = useCallback((event: BookWsEvent) => {
    dispatchProgress(event)
  }, [])

  // ── 选择器 ────────────────────────────────────────────────────────

  const selectedPage: Page | null = useMemo(() => {
    if (!detail || !selectedPageId) return null
    return detail.pages.find(p => p.id === selectedPageId) || null
  }, [detail, selectedPageId])

  // 阅读顺序就是页面顺序——侧栏显示相同的序列。
  const pageNeighbours = useMemo(() => {
    if (!detail || !selectedPageId) return { previous: null, next: null }
    const index = detail.pages.findIndex(p => p.id === selectedPageId)
    if (index < 0) return { previous: null, next: null }
    return {
      previous: detail.pages[index - 1] || null,
      next: detail.pages[index + 1] || null,
    }
  }, [detail, selectedPageId])

  const selectedPageChatSessionId = useMemo(() => {
    if (!detail?.book || !selectedPage) return null
    const sessions = detail.book.metadata?.page_chat_sessions
    // URL 所请求的会话，当它挂在这个页面上时。
    if (requestedChatId && selectedPage.id === requestedPageId) return requestedChatId
    return sessions?.[selectedPage.id] || null
  }, [detail?.book, selectedPage, requestedChatId, requestedPageId])

  const canEditBook = detail?.book.can_edit !== false
  const expectedRevision = detail?.book.revision
  /** 我们所知的最新修订号——见 `revisionRef`。 */
  const currentRevision = useCallback(
    () => revisionRef.current ?? detail?.book.revision,
    [detail]
  )

  // ── 处理器 ────────────────────────────────────────────────────────

  const handleNewBook = () => {
    if (!canCreateBook) return
    setSelectedBookId(null)
    setDetail(null)
    setPendingBook(null)
    setPendingProposal(null)
    setSelectedPageId(null)
    setView('creator')
  }

  useCreateRequest(handleNewBook)

  // 定义在下方 handleSelectBook 之后。
  const lastDeepLinkedBookId = useRef<string | null>(null)

  const handleSelectBook = useCallback(
    async (id: string | null, openPageId?: string | null) => {
      const requestId = ++selectionRequestRef.current
      if (!id) {
        setSelectedBookId(null)
        setDetail(null)
        setView('list')
        if (requestedBookId) router.push(bookRoute())
        return
      }
      const targetPath = bookRoute(id, openPageId)
      if (requestedBookId !== id || (openPageId && requestedPageId !== openPageId)) {
        router.push(targetPath)
      }
      setSelectedBookId(id)
      const data = await loadBookDetail(id, () => selectionRequestRef.current === requestId)
      if (selectionRequestRef.current !== requestId) return
      const hasReadableContent = data.pages.some(
        p => p.status !== 'pending' || (p.block_count ?? p.blocks.length) > 0
      )
      const canEdit = data.book.can_edit !== false
      if (canEdit && data.book.status === 'draft' && data.book.proposal) {
        setPendingBook(data.book)
        setPendingProposal(data.book.proposal)
        setView('creator')
      } else if (
        canEdit &&
        data.book.status === 'spine_ready' &&
        data.spine &&
        !hasReadableContent
      ) {
        // 骨架已确认但还没构建任何内容——编辑器仍是正确的位置。
        // 一旦任何章节存在，阅读器就是。
        setView('spine')
      } else {
        // 从读者上次停下的地方继续——`current_page_id` 正是为此而生，
        // 而此前从未有代码读取过它。
        const requested = (openPageId && data.pages.find(p => p.id === openPageId)) || null
        const resumed = data.pages.find(p => p.id === data.progress.current_page_id) || null
        const firstReady = data.pages.find(p => p.status === 'ready') || null
        const target = requested || resumed || firstReady || data.pages[0] || null
        setSelectedPageId(target?.id || null)
        setView('reader')
      }
    },
    [loadBookDetail, requestedBookId, requestedPageId, router]
  )

  // 资源标识属于路径：/books/<book>[/pages/<page>]。
  useEffect(() => {
    if (!requestedBookId) {
      lastDeepLinkedBookId.current = null
      if (selectedBookId) void handleSelectBook(null)
      return
    }
    if (requestedBookId === selectedBookId) return
    if (requestedBookId === lastDeepLinkedBookId.current) return
    lastDeepLinkedBookId.current = requestedBookId
    // 外壳现在先于图书存在而绘制，因此加载失败必须明确说出来并把读者
    // 送回去；否则外壳就是他们停留的地方。不选择任何内容则返回书库及其 URL。
    void handleSelectBook(requestedBookId, requestedPageId).catch(err => {
      if (lastDeepLinkedBookId.current !== requestedBookId) return
      notify(
        t('{{action}} failed: {{reason}}', {
          action: t('Open book'),
          reason: bookErrorMessage(err, t),
        }),
        { tone: 'error', durationMs: 8000 }
      )
      console.error('Open book failed:', err)
      void handleSelectBook(null)
    })
  }, [requestedBookId, requestedPageId, selectedBookId, handleSelectBook, t])

  useEffect(() => {
    if (view !== 'reader' || !selectedBookId) {
      if (!selectedBookId) setLearningCaptures([])
      return
    }
    void refreshLearningCaptures(selectedBookId)
  }, [view, selectedBookId, refreshLearningCaptures])

  const handleDeleteBook = async (id: string) =>
    guard('Delete book', async () => {
      // 书库卡片已经要求第二次点击来确认。
      await bookApi.delete(id)
      if (selectedBookId === id) {
        setSelectedBookId(null)
        setDetail(null)
        setView('list')
        router.replace(bookRoute())
      }
      await refreshBooks()
    })

  const handleResumeBook = async () => {
    if (!detail || !canEditBook) return
    setResumingBook(true)
    try {
      await bookApi.resume(detail.book.id, currentRevision())
      await loadBookDetail(detail.book.id)
      await refreshBooks()
    } catch (err) {
      const msg = bookErrorMessage(err, t)
      notify(t('Could not resume: {{message}}', { message: msg }), {
        tone: 'error',
        durationMs: 8000,
      })
    } finally {
      setResumingBook(false)
    }
  }

  const handlePauseBook = async () => {
    if (!detail || !canEditBook || detail.book.status !== 'compiling') return
    setPausingBook(true)
    try {
      const result = await bookApi.pause(detail.book.id, currentRevision())
      applyBookRevision(result.book_revision)
      await loadBookDetail(detail.book.id)
      await refreshBooks()
    } catch (err) {
      const msg = bookErrorMessage(err, t)
      notify(t('Could not pause: {{message}}', { message: msg }), {
        tone: 'error',
        durationMs: 8000,
      })
    } finally {
      setPausingBook(false)
    }
  }

  const handleRebuildBook = async () =>
    guard('Rebuild book', async () => {
      if (!detail || !canEditBook) return
      setRebuildingBook(true)
      try {
        await bookApi.rebuild(detail.book.id, true, currentRevision())
        const refreshed = await loadBookDetail(detail.book.id)
        setSelectedPageId(refreshed.pages[0]?.id || null)
        setView('reader')
        await refreshBooks()
      } finally {
        setRebuildingBook(false)
      }
    })

  const handleCreate = async (payload: {
    user_intent: string
    chat_session_id: string
    chat_selections: Array<{ session_id: string; message_ids: number[] }>
    knowledge_bases: string[]
    notebook_refs: Array<Record<string, unknown>>
    question_categories: number[]
    question_entries: number[]
    language: string
    fallback_language: string
    depth: BookDepth
  }) => {
    setCreating(true)
    try {
      const result = await bookApi.create(payload, handleCreationEvent)
      setPendingBook(result.book)
      setPendingProposal(result.proposal)
      setSelectedBookId(result.book.id)
      router.push(bookRoute(result.book.id))
      await refreshBooks()
    } finally {
      setCreating(false)
    }
  }

  const handleConfirmProposal = async (edited: BookProposal) => {
    if (!pendingBook || pendingBook.can_edit === false) return
    setConfirmingProposal(true)
    try {
      // 不传每操作的回调：图书现在有了自己的流，
      // `useBookStream` 已经在监听。再传一个会把每个事件喂给时间线两次。
      const result = await bookApi.confirmProposal(pendingBook.id, edited, pendingBook.revision)
      setPendingBook(result.book)
      setPendingProposal(null)
      await loadBookDetail(result.book.id)
      setView('spine')
      await refreshBooks()
    } finally {
      setConfirmingProposal(false)
    }
  }

  const handleConfirmSpine = async (
    spine: Spine,
    autoCompile: boolean,
    blockTypes: string[] | null
  ) => {
    if (!detail || !canEditBook) return
    setConfirmingSpine(true)
    try {
      const confirmed = await bookApi.confirmSpine(
        detail.book.id,
        spine,
        autoCompile,
        currentRevision(),
        blockTypes ?? undefined
      )
      // 认领这次调用刚刚推进的令牌，在任何其他逻辑运行之前。
      // 下面的刷新也会拿到它，但同一处理器中启动的编译
      // 不能读到旧令牌。
      applyBookRevision(confirmed.book_revision)
      const refreshed = await loadBookDetail(detail.book.id)
      const firstPage = refreshed.pages[0] || null
      setSelectedPageId(firstPage?.id || null)
      setView('reader')
      if (firstPage && canEditBook) {
        void compilePage(firstPage.id)
      }
      await refreshBooks()
    } finally {
      setConfirmingSpine(false)
    }
  }

  const compilePage = useCallback(
    async (pageId: string, force = false) => {
      if (!selectedBookId || !canEditBook) return
      setCompilingPageId(pageId)
      try {
        // 进度经由图书的流传送；这个调用只等待完成的页面。
        // 引擎会把它与已在进行的运行合并，因此打开一个 worker 先到达的
        // 页面是零成本的。
        const run = async () => {
          const { page, book_revision } = await bookApi.compilePage(
            selectedBookId,
            pageId,
            force,
            currentRevision()
          )
          applyBookRevision(book_revision)
          mergePage(page)
          schedulePageRefresh(pageId)
        }
        try {
          await run()
        } catch (err) {
          // 过期令牌不是一次失败的编译，而把它报告为"生成失败"正是整个功能
          // 看起来坏掉的原因。先追上图书的状态，再重试一次。
          if (!(err instanceof BookApiError) || err.status !== 409) throw err
          await loadBookDetail(selectedBookId)
          await run()
        }
      } catch (err) {
        const msg = bookErrorMessage(err, t)
        notify(t('Compile failed: {{message}}', { message: msg }), {
          tone: 'error',
          durationMs: 8000,
        })
        console.error('compilePage failed:', err)
        void loadBookDetail(selectedBookId)
      } finally {
        setCompilingPageId(current => (current === pageId ? null : current))
      }
    },
    [
      selectedBookId, canEditBook, currentRevision, applyBookRevision, mergePage,
      schedulePageRefresh, loadBookDetail, t,
    ]
  )

  const handleSelectPage = useCallback(
    (pageId: string) => {
      setSelectedPageId(pageId)
      if (selectedBookId && requestedPageId !== pageId) {
        router.push(bookRoute(selectedBookId, pageId))
      }
      if (!detail) return

      const page = detail.pages.find(p => p.id === pageId)
      if (!page) return
      // 水合由下方的阅读器 effect 处理，它对进入页面的每条路由都会触发——
      // 包括打开图书的那条。
      if (
        canEditBook &&
        detail.book.status !== 'paused' &&
        page.status !== 'ready' &&
        page.status !== 'generating'
      ) {
        void compilePage(pageId)
      }
    },
    [detail, canEditBook, compilePage, requestedPageId, router, selectedBookId]
  )

  // 已打开图书上的 ?page= 变化只是移动阅读器。
  const lastDeepLinkedPageId = useRef<string | null>(null)
  useEffect(() => {
    if (!requestedPageId || !requestedBookId) return
    if (requestedBookId !== selectedBookId) return
    const routeKey = `${requestedBookId}:${requestedPageId}`
    if (routeKey === lastDeepLinkedPageId.current) return
    lastDeepLinkedPageId.current = routeKey
    if (requestedPageId !== selectedPageId) handleSelectPage(requestedPageId)
  }, [requestedPageId, requestedBookId, selectedBookId, selectedPageId, handleSelectPage])

  // 打开图书会直接落在一页上而不经过 `handleSelectPage`，
  // 因此也要在这里水合并记录访问。ref 防止更新后的进度返回时
  // 让记录访问的动作再次触发自身。
  const recordedVisitRef = useRef<string | null>(null)
  useEffect(() => {
    if (view !== 'reader' || !selectedBookId || !selectedPage) return
    if (needsHydration(selectedPage)) void hydratePage(selectedPage.id)

    const key = `${selectedBookId}:${selectedPage.id}`
    if (recordedVisitRef.current === key) return
    recordedVisitRef.current = key
    const bookId = selectedBookId
    void bookApi
      .markVisited(bookId, selectedPage.id)
      .then(({ progress }) =>
        setDetail(current =>
          current && current.book.id === bookId ? { ...current, progress } : current
        )
      )
      .catch(() => {
        // 位置记录是尽力而为。
      })
  }, [view, selectedBookId, selectedPage, hydratePage])

  const handleUpdateBody = async (block: Block, body: string) => {
    if (!detail || !selectedPage) return
    const pageId = selectedPage.id
    try {
      const { book_revision } = await bookApi.updateBlock({
        book_id: detail.book.id,
        page_id: pageId,
        block_id: block.id,
        body,
        expected_revision: currentRevision(),
      })
      applyBookRevision(book_revision)
      await hydratePage(pageId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      notify(t('Could not save your edit: {{message}}', { message: msg }), {
        tone: 'error',
        durationMs: 8000,
      })
      if (err instanceof BookApiError && err.status === 409) {
        await loadBookDetail(detail.book.id)
      }
      throw err
    }
  }

  const handleToggleBookmark = async () =>
    guard('Bookmark', async () => {
      if (!detail || !selectedPage) return
      const bookId = detail.book.id
      const { progress } = await bookApi.toggleBookmark(bookId, selectedPage.id)
      setDetail(current =>
        current && current.book.id === bookId ? { ...current, progress } : current
      )
    })

  const handleRegenerateBlock = async (block: Block) => {
    if (!detail || !selectedPage) return
    const pageId = selectedPage.id
    try {
      const { book_revision } = await bookApi.regenerateBlock(
        detail.book.id,
        pageId,
        block.id,
        undefined,
        currentRevision()
      )
      applyBookRevision(book_revision)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      notify(t('Regenerate block failed: {{message}}', { message: msg }), {
        tone: 'error',
        durationMs: 8000,
      })
      console.error('regenerateBlock failed:', err)
    } finally {
      await hydratePage(pageId)
    }
  }

  const handleDeleteBlock = async (block: Block) =>
    guard('Delete block', async () => {
      if (!detail || !selectedPage) return
      const { book_revision } = await bookApi.deleteBlock(
        detail.book.id,
        selectedPage.id,
        block.id,
        currentRevision()
      )
      applyBookRevision(book_revision)
      await hydratePage(selectedPage.id)
    })

  const handleMoveBlock = async (block: Block, direction: 'up' | 'down') =>
    guard('Move block', async () => {
      if (!detail || !selectedPage) return
      const idx = selectedPage.blocks.findIndex(b => b.id === block.id)
      if (idx < 0) return
      const newPos = direction === 'up' ? idx - 1 : idx + 1
      if (newPos < 0 || newPos >= selectedPage.blocks.length) return
      const { book_revision } = await bookApi.moveBlock(
        detail.book.id,
        selectedPage.id,
        block.id,
        newPos,
        currentRevision()
      )
      applyBookRevision(book_revision)
      await hydratePage(selectedPage.id)
    })

  const handleChangeBlockType = async (block: Block, newType: BlockType) =>
    guard('Change block type', async () => {
      if (!detail || !selectedPage) return
      const { book_revision } = await bookApi.changeBlockType({
        book_id: detail.book.id,
        page_id: selectedPage.id,
        block_id: block.id,
        new_type: newType,
        expected_revision: currentRevision(),
      })
      applyBookRevision(book_revision)
      await hydratePage(selectedPage.id)
    })

  const handleInsertBlock = async (block_type: BlockType) =>
    guard('Insert block', async () => {
      if (!detail || !selectedPage) return
      const { book_revision } = await bookApi.insertBlock({
        book_id: detail.book.id,
        page_id: selectedPage.id,
        block_type,
        expected_revision: currentRevision(),
      })
      applyBookRevision(book_revision)
      await hydratePage(selectedPage.id)
    })

  const handleDeepDive = async (topic: string, blockId: string) =>
    guard('Deep dive', async () => {
      if (!detail || !selectedPage) return
      setPendingDeepDiveTopic(topic)
      try {
        const result = await bookApi.deepDive({
          book_id: detail.book.id,
          parent_page_id: selectedPage.id,
          topic,
          block_id: blockId,
          expected_revision: currentRevision(),
        })
        applyBookRevision(result.book_revision)
        // 一次深潜会添加一页，所以章节列表本身也变了。
        const refreshed = await loadBookDetail(detail.book.id)
        const newPage = refreshed.pages.find(p => p.id === result.page.id)
        if (newPage) {
          setSelectedPageId(newPage.id)
          mergePage(result.page)
        }
      } finally {
        setPendingDeepDiveTopic(null)
      }
    })

  const handleQuizAttempt = async (block: Block, args: QuizAttemptArgs) =>
    guard('Record answer', async () => {
      if (!detail || !selectedPage) return
      const bookId = detail.book.id
      const key = `${bookId}:${selectedPage.id}:${block.id}:${args.questionId || ''}`
      const answer = `${args.userAnswer || ''}:${String(args.isCorrect)}`
      const pending = pendingQuizSubmissions.current.get(key)
      const submissionId = pending?.answer === answer ? pending.id : randomUuid()
      pendingQuizSubmissions.current.set(key, { answer, id: submissionId })
      const { progress } = await bookApi.recordQuizAttempt({
        book_id: bookId,
        page_id: selectedPage.id,
        block_id: block.id,
        question_id: args.questionId,
        user_answer: args.userAnswer,
        is_correct: args.isCorrect,
        submission_id: submissionId,
      })
      if (pendingQuizSubmissions.current.get(key)?.id === submissionId) {
        pendingQuizSubmissions.current.delete(key)
        setDetail(current =>
          current && current.book.id === bookId ? { ...current, progress } : current
        )
      }
    })

  /**
   * 为一个主题添加补救提示 + 讲解 + 更简单的测验。
   *
   * 只能显式请求，绝不自动。这会为页面增加三个生成的块，而让它毫无预告地
   * 出现在读者下方——每点错一次就一次，且没有任何机制阻止第二轮——
   * 既吓人又昂贵。
   */
  const handleRequestSupplement = async (block: Block) => {
    if (!detail || !selectedPage) return
    const pageId = selectedPage.id
    const topic = (block.params?.topic as string | undefined) || selectedPage.title || ''
    setSupplementingBlockId(block.id)
    try {
      const { book_revision } = await bookApi.supplement(
        detail.book.id,
        pageId,
        topic,
        currentRevision()
      )
      applyBookRevision(book_revision)
      await hydratePage(pageId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      notify(t('Could not add extra practice: {{message}}', { message: msg }), {
        tone: 'error',
        durationMs: 8000,
      })
    } finally {
      setSupplementingBlockId(null)
    }
  }

  const refreshCapturesSorted = useCallback((captures: LearningCapture[]) => {
    return [...captures].sort((a, b) => b.updated_at - a.updated_at)
  }, [])

  const applyCapturePatch = useCallback(
    (capture: LearningCapture) => {
      setLearningCaptures(current =>
        refreshCapturesSorted(
          current.some(item => item.id === capture.id)
            ? current.map(item => (item.id === capture.id ? capture : item))
            : [capture, ...current]
        )
      )
    },
    [refreshCapturesSorted]
  )

  const handleCaptureSelection = async (payload: {
    page_id: string
    block_id: string
    source_text: string
    context_before?: string
    context_after?: string
    source_locator?: string
  }) => {
    if (!detail) return
    const result = await bookApi.createLearningCapture(detail.book.id, {
      ...payload,
      book_title: detail.book.title,
      chapter_title: selectedPage?.title || '',
    })
    applyCapturePatch(result.capture)
  }

  const handleApproveCapture = async (capture: LearningCapture) => {
    if (!detail) return
    const result = await bookApi.updateLearningCapture(detail.book.id, capture.id, {
      status: 'approved',
    })
    applyCapturePatch(result.capture)
    notify(t('Capture approved'), {
      tone: 'success',
      durationMs: 3000,
    })
  }

  const handleRejectCapture = async (capture: LearningCapture) => {
    if (!detail) return
    const result = await bookApi.updateLearningCapture(detail.book.id, capture.id, {
      status: 'rejected',
    })
    applyCapturePatch(result.capture)
    notify(t('Capture rejected'), {
      tone: 'info',
      durationMs: 3000,
    })
  }

  const handlePageChatSession = async (sessionId: string) =>
    guard('Link chat session', async () => {
      if (!detail || !selectedPage || !sessionId) return
      const existing = detail.book.metadata?.page_chat_sessions?.[selectedPage.id]
      if (existing === sessionId) return
      const result = await bookApi.setPageChatSession(detail.book.id, selectedPage.id, sessionId)
      setDetail(current =>
        current && current.book.id === result.book.id ? { ...current, book: result.book } : current
      )
    })

  const refreshAfterEdit = async () => {
    if (!selectedBookId) return
    const data = await loadBookDetail(selectedBookId)
    if (selectedPageId && data.pages.some(page => page.id === selectedPageId)) await hydratePage(selectedPageId)
    else setSelectedPageId(data.pages[0]?.id || null)
  }

  // ── 渲染 ──────────────────────────────────────────────────────────

  // 客户端路由变化可能先于下一本书的详情到达。
  // 不要把上一个阅读器、侧栏和活动带进新的 URL。
  const displayView = requestedBookId && (selectedBookId !== requestedBookId || detail?.book.id !== requestedBookId)
    ? 'opening' : view

  const openBook = detail?.book || pendingBook || null
  return (
    <div className="flex h-full w-full min-w-0 flex-col">
      {/* 「本书 / 其他书」: 图书从顶栏切换到其他书。详情到达前行保持其高度，
          使面包屑出现时阅读器不会跳动。 */}
      {requestedBookId && (
        <div
          className={`min-w-0 shrink-0 items-center ${
            detail?.spine && canEditBook ? "flex min-h-[30px]" : "flex min-h-[30px] lg:hidden"
          }`}
        >
          {openBook ? (
            <BookCrumb id={openBook.id} label={openBook.title || t('Untitled book')} />
          ) : (
            <div
              aria-hidden
              className="h-[30px] w-40 animate-pulse rounded-md bg-[var(--muted)]"
            />
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2 pl-2">
            {displayView === 'reader' && (
              <button
                ref={chaptersButtonRef}
                type="button"
                onClick={() => setChaptersOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={chaptersOpen}
                aria-controls="book-chapters-drawer"
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)]/40 hover:text-[var(--foreground)] lg:hidden"
              >
                <ListTree className="h-3.5 w-3.5" />
                {t('Chapters')}
              </button>
            )}
            {detail?.spine && canEditBook && (
              <button
                className="mr-1 text-xs sm:text-sm"
                onClick={() => setStructureOpen(true)}
              >
                {t('Edit book structure')}
              </button>
            )}
          </div>
        </div>
      )}

      {chaptersOpen && displayView === 'reader' && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div
            aria-hidden
            className="absolute inset-0 bg-[var(--overlay)]"
            onClick={closeChapters}
          />
          <div
            id="book-chapters-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t('Chapters')}
            className="absolute inset-y-0 left-0 w-[232px] max-w-[86vw] bg-[var(--secondary)] shadow-xl"
          >
            <BookSidebar
              book={detail?.book || pendingBook || null}
              onBackToLibrary={() => {
                setChaptersOpen(false)
                void handleSelectBook(null)
              }}
              pages={detail?.pages || []}
              selectedPageId={selectedPageId}
              onSelectPage={pageId => {
                setChaptersOpen(false)
                handleSelectPage(pageId)
              }}
              onRebuild={detail && canEditBook ? () => void handleRebuildBook() : undefined}
              rebuilding={rebuildingBook}
              visitedPageIds={detail?.progress.visited_page_ids}
              bookmarkedPageIds={detail?.progress.bookmarked_page_ids}
              onClose={closeChapters}
            />
          </div>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1">
      {displayView === 'opening' && (
        <div
          aria-hidden
          className="hidden w-[232px] shrink-0 lg:block"
        />
      )}
      {displayView !== 'list' && displayView !== 'creator' && displayView !== 'opening' && (
        <div className="hidden shrink-0 lg:flex">
          <BookSidebar
            book={detail?.book || pendingBook || null}
            onBackToLibrary={() => void handleSelectBook(null)}
            pages={detail?.pages || []}
            selectedPageId={selectedPageId}
            onSelectPage={handleSelectPage}
            onRebuild={detail && canEditBook ? () => void handleRebuildBook() : undefined}
            rebuilding={rebuildingBook}
            visitedPageIds={detail?.progress.visited_page_ids}
            bookmarkedPageIds={detail?.progress.bookmarked_page_ids}
          />
        </div>
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--background)]">
        {structureOpen && detail?.spine && canEditBook && <BookStructureEditor key={detail.book.id} detail={detail} onChanged={refreshAfterEdit} onClose={() => setStructureOpen(false)} />}
        {/* 一个槽位、一个位置、所有视图。前身把一张渐变进度卡片*塞进*
            创建器的滚动内容里，又让第二个 chip 悬浮在角落，于是开始生成
            把页面推下去，完成生成又把页面弹回来，两处读数对要显示什么
            各执一词。固定槽位于视图上方：只有读者要求时它才改变高度。 */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {displayView !== 'list' && displayView !== 'opening' && (
            <BookGenerationActivity
              book={detail?.book || pendingBook || null}
              pages={detail?.pages || []}
              spine={detail?.spine}
              generation={detail?.generation}
              progress={progress}
              onOpenPage={detail ? handleSelectPage : undefined}
              onPause={
                canEditBook && detail?.book.status === 'compiling'
                  ? () => void handlePauseBook()
                  : undefined
              }
              onResume={canEditBook && detail ? () => void handleResumeBook() : undefined}
              pausing={pausingBook}
              resuming={resumingBook}
            />
          )}
          <div className="min-h-0 flex-1 overflow-hidden">
          {displayView === 'opening' && (
            <div role="status" aria-busy="true" className="flex h-full w-full items-center justify-center gap-2 text-[12px] text-[var(--muted-foreground)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <BookLoadingText />
            </div>
          )}

          {displayView === 'list' && (
            <BookLibrary
              books={books}
              loading={loadingBooks}
              error={booksError}
              onRetry={() => void refreshBooks()}
              canCreate={canCreateBook}
              onNewBook={handleNewBook}
              onSelectBook={id => void handleSelectBook(id)}
              onDeleteBook={id => void handleDeleteBook(id)}
            />
          )}

          {displayView === 'creator' && (
            <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
              <BookCreator
                back={<button type="button" onClick={() => void handleSelectBook(null)} className="dt-section-back inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft size={14} />{t('All books')}</button>}
                book={pendingBook}
                onCreate={handleCreate}
                loading={creating}
                proposal={pendingProposal}
                onConfirmProposal={handleConfirmProposal}
                confirmLoading={confirmingProposal}
              />
            </div>
          )}

          {displayView === 'spine' && detail?.spine && (
            <div className="flex h-full flex-col overflow-hidden">
              <div className="flex-1 overflow-hidden">
                <SpineEditor
                  key={`${detail.spine.book_id}:${detail.spine.version}`}
                  spine={detail.spine}
                  onConfirm={handleConfirmSpine}
                  loading={confirmingSpine}
                  depth={detail.book.depth}
                  initialBlockTypes={
                    Array.isArray(detail.book.metadata?.block_types)
                      ? (detail.book.metadata.block_types as string[])
                      : undefined
                  }
                />
              </div>
            </div>
          )}

          {displayView === 'reader' && (
            // 列布局让横幅把阅读器向下推而不是溢出它——
            // `PageReader` 填满剩下的高度。
            <div className="flex h-full flex-col overflow-hidden">
              <BookPausedBanner
                book={detail?.book || null}
                onResume={canEditBook ? () => void handleResumeBook() : undefined}
                resuming={resumingBook}
              />
              <BookHealthBanner
                bookId={selectedBookId}
                refreshKey={detail?.book.updated_at}
                expectedRevision={expectedRevision}
                onRevisionChange={applyBookRevision}
                explorationFailed={!!detail?.book.metadata?.exploration_failed}
                onRecompile={
                  canEditBook
                    ? pageId => {
                        setSelectedPageId(pageId)
                        void compilePage(pageId, true)
                      }
                    : undefined
                }
              />
              {detail?.book.source === 'shared' && (
                <div className="mx-6 mt-3 rounded-lg border border-sky-300/60 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100">
                  {canEditBook
                    ? t(
                        'Shared book: content edits affect everyone who can access it. Reading progress and captures remain private to you.'
                      )
                    : t(
                        'Shared book (read only): your reading progress, bookmarks and captures remain private to you.'
                      )}
                </div>
              )}
              {/* 阅读器拥有剩余的高度；摘录收件箱以自然高度位于其下。
                  两者都需要这里是一个 flex 列——这里的普通块会把
                  `PageReader` 的 `h-full` 塌缩为 auto，从而让正文停止滚动，
                  并把翻页页脚推出视野。 */}
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="min-h-0 flex-1 overflow-hidden">
                  <PageReader
                    page={selectedPage}
                    bookId={detail?.book.id}
                    bookLanguage={detail?.book.language}
                    loading={!!compilingPageId && compilingPageId === selectedPage?.id}
                    onRegenerateBlock={
                      canEditBook ? block => void handleRegenerateBlock(block) : undefined
                    }
                    onDeleteBlock={canEditBook ? block => void handleDeleteBlock(block) : undefined}
                    onMoveBlock={(block, dir) =>
                      canEditBook ? void handleMoveBlock(block, dir) : undefined
                    }
                    onChangeBlockType={(block, t) =>
                      canEditBook ? void handleChangeBlockType(block, t) : undefined
                    }
                    onInsertBlock={canEditBook ? t => handleInsertBlock(t) : undefined}
                    onDeepDive={(topic, blockId) =>
                      canEditBook ? handleDeepDive(topic, blockId) : undefined
                    }
                    onOpenPage={pageId => handleSelectPage(pageId)}
                    onQuizAttempt={(block, args) => void handleQuizAttempt(block, args)}
                    onRequestSupplement={
                      canEditBook ? block => void handleRequestSupplement(block) : undefined
                    }
                    supplementingBlockId={supplementingBlockId}
                    onUpdateBody={canEditBook ? handleUpdateBody : undefined}
                    attempts={detail?.progress.quiz_attempts}
                    previousPage={pageNeighbours.previous}
                    nextPage={pageNeighbours.next}
                    onNavigate={handleSelectPage}
                    bookmarked={
                      !!selectedPage &&
                      !!detail?.progress.bookmarked_page_ids.includes(selectedPage.id)
                    }
                    onToggleBookmark={() => void handleToggleBookmark()}
                    pendingDeepDiveTopic={pendingDeepDiveTopic}
                    onRecompile={
                      canEditBook && selectedPage
                        ? () => void compilePage(selectedPage.id, true)
                        : undefined
                    }
                    onCaptureSelection={payload =>
                      void guard('Save selection', () => handleCaptureSelection(payload))
                    }
                  />
                </div>
                {/* 包装随面板而去：一条什么都没有的带边框条，
                    只是换个名字占据同样的空间。 */}
                {learningCaptures.length > 0 && (
                <div className="shrink-0 px-8 py-3">
                  <LearningCapturePanel
                    captures={learningCaptures}
                    loading={loadingLearningCaptures}
                    onApprove={capture =>
                      void guard('Approve capture', () => handleApproveCapture(capture))
                    }
                    onReject={capture =>
                      void guard('Reject capture', () => handleRejectCapture(capture))
                    }
                  />
                </div>
                )}
              </div>
            </div>
          )}

          {displayView === 'spine' && !detail?.spine && (
            <div className="flex h-full items-center justify-center text-[var(--muted-foreground)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Loading spine…')}
            </div>
          )}
          </div>
        </div>

        {displayView === 'reader' && !chatOpen && (
          <button
            onClick={() => setChatOpen(true)}
            className="absolute bottom-20 right-4 inline-flex items-center gap-2 rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] shadow-lg hover:opacity-90"
          >
            <MessageSquare className="h-4 w-4" />
            {t('Chat')}
          </button>
        )}

        {displayView === 'reader' && chatOpen && (
          <BookChatPanel
            book={detail?.book || null}
            page={selectedPage}
            open={chatOpen}
            onClose={() => setChatOpen(false)}
            initialSessionId={selectedPageChatSessionId}
            onSessionResolved={sessionId => void handlePageChatSession(sessionId)}
            onBookChanged={refreshAfterEdit}
          />
        )}
      </div>
      </div>
    </div>
  )
}
