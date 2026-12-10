import lazyComponent from "@/router/lazy-component"
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  BookmarkPlus,
  Highlighter,
  MessageSquareQuote,
  MoreHorizontal,
  StickyNote,
  Underline,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Tooltip from '@/core/ui/Tooltip'
import { useDevice } from '@/hooks/useDevice'
import { ANNOTATION_COLORS, ANNOTATION_SWATCH, type AnnotationColor } from '@/utils/reading-api'
import { PlayAudioButton } from '@/widgets/voice/SpeechButton'

const AddToNote = lazyComponent(() => import('@/modules/notes/components/AddToNote'), { ssr: false })

export interface AnnotationPopoverProps {
  /** 选区终点的视口坐标。 */
  anchor: { x: number; y: number }
  quote: string
  noteSource?: { title: string; url: string; id: string }
  onHighlight: (color: AnnotationColor) => void
  onUnderline: (color: AnnotationColor) => void
  onNote: (note: string, color: AnnotationColor) => void
  onCitation: (color: AnnotationColor) => void
  onAsk: () => void
  onDismiss: () => void
  /**
   * 针对选区的 AI 操作，以第二行形式显示在标注工具下方。
   * 没有这些操作时，弹层就是一贯的标注工具栏，
   * 并以 "Ask about this" 作为最后一个图标。
   */
  aiActions?: PopoverAiAction[]
}

export interface PopoverAiAction {
  key: string
  /** 简短的胶囊文字（"Explain"）；`title` 携带完整名称。 */
  label: string
  title: string
  onClick: () => void
}

/** 放得下这一行、其余收入 ⋯ 菜单的胶囊数量。 */
const INLINE_AI_ACTIONS = 3

/** 底部面板需要下拉多少距离，拖动才算作"关闭"。 */
const DRAG_CLOSE_THRESHOLD = 48

/**
 * 出现在选区上方的工具栏。
 *
 * 桌面端以固定坐标定位，并在挂载后钳制在窗口范围内，因此靠近顶部或
 * 右缘的选区仍能显示完整工具栏而不是被裁掉——这是用户实际会遇到的
 * 问题，因为值得标注的文字往往在页面顶部。
 *
 * 768px 以下改为底部卡片（#916）：长按唤出的锚定弹层会与系统选择菜单
 * 争夺手指附近的同一片像素，因此在手机上面板落到屏幕底部。收起状态的
 * 各行无需滚动即可容纳；展开状态——笔记编辑器、额外的 AI 操作——
 * 使用限高、可滚动的主体；此外拖拽把手提供下拉关闭，与 Escape 和
 * 点击页面并列。
 *
 * 关闭方式为 Escape 和外部 pointerdown。刻意不使用 blur：点击色块会
 * 使工具栏失焦，基于 blur 的关闭会与点击竞争，导致每隔一个标注就被吞掉。
 */
export function AnnotationPopover({
  anchor,
  quote,
  noteSource,
  onHighlight,
  onUnderline,
  onNote,
  onCitation,
  onAsk,
  onDismiss,
  aiActions,
}: AnnotationPopoverProps) {
  const { t } = useTranslation()
  const { isMobile } = useDevice()
  const ref = useRef<HTMLDivElement | null>(null)
  const [color, setColor] = useState<AnnotationColor>('yellow')
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const [overflowOpen, setOverflowOpen] = useState(false)
  const inlineAi = aiActions?.slice(0, INLINE_AI_ACTIONS) ?? []
  const overflowAi = aiActions?.slice(INLINE_AI_ACTIONS) ?? []
  const [position, setPosition] = useState({ left: anchor.x, top: anchor.y })

  // -- 拖动下拉关闭 ---------------------------------------------------------
  //
  // 只有把手可拖动；卡片主体保持可交互，因此内部的滚动或点击
  // 不会被误认为"关闭"。阈值取得较宽松：无意的轻移只是让面板
  // 在视觉上移动，而不会将其关闭。
  const dragRef = useRef<{ id: number; startY: number } | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const onHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = { id: event.pointerId, startY: event.clientY }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // jsdom / 少数不支持捕获的引擎：元素级处理器仍会触发。
    }
  }
  const onHandlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    setDragOffset(Math.max(0, event.clientY - drag.startY))
  }
  const onHandlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    dragRef.current = null
    const travelled = Math.max(0, event.clientY - drag.startY)
    setDragOffset(0)
    if (travelled >= DRAG_CLOSE_THRESHOLD) onDismiss()
  }

  useLayoutEffect(() => {
    if (isMobile) return
    const element = ref.current
    if (!element) return
    const box = element.getBoundingClientRect()
    const margin = 10
    // 优先放在选区上方；上方空间不足时翻转到下方。
    let top = anchor.y - box.height - margin
    if (top < margin) top = anchor.y + 24
    const left = Math.min(
      Math.max(margin, anchor.x - box.width / 2),
      window.innerWidth - box.width - margin
    )
    setPosition({
      left,
      top: Math.min(top, window.innerHeight - box.height - margin),
    })
  }, [anchor.x, anchor.y, isMobile, noteOpen, overflowOpen])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onDismiss()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onDismiss()
    }
    document.addEventListener('keydown', onKey)
    // 捕获阶段：否则阅读器自身的 mouseup 处理器会先于本监听器
    // 执行并清空选区。
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [onDismiss])

  // 这些行由两种形态共用；不同的只是它们所在的框架。`expanded`
  // 决定主体何时变长：笔记编辑器和溢出操作列表这两种状态的内容
  // 可能超出拇指可达范围，因此由它们把主体切换为限高可滚动。
  const expanded = noteOpen || overflowOpen

  const body = (
    <>
      <div className="flex items-center gap-1">
        <div onPointerDown={event => event.preventDefault()}>
          <PlayAudioButton
            key={quote}
            content={quote}
            autoPlayFresh={false}
            selection
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--foreground)] transition hover:bg-[var(--muted)]"
          />
        </div>
        <div className="flex items-center gap-0.5 pr-1">
          {ANNOTATION_COLORS.map(swatch => (
            <Tooltip key={swatch} label={t(swatchLabel(swatch))} side="top">
              <button
                type="button"
                aria-label={t(swatchLabel(swatch))}
                aria-pressed={color === swatch}
                onClick={() => setColor(swatch)}
                className={`h-5 w-5 rounded-full border transition ${
                  color === swatch
                    ? 'border-[var(--foreground)] scale-110'
                    : 'border-black/10 hover:scale-105'
                }`}
                style={{ background: ANNOTATION_SWATCH[swatch] }}
              />
            </Tooltip>
          ))}
        </div>
        <span className="h-5 w-px bg-[var(--border)]" aria-hidden />
        <IconButton icon={Highlighter} label={t('Highlight')} onClick={() => onHighlight(color)} />
        <IconButton icon={Underline} label={t('Underline')} onClick={() => onUnderline(color)} />
        <IconButton
          icon={StickyNote}
          label={t('Add note')}
          active={noteOpen}
          onClick={() => setNoteOpen(open => !open)}
        />
        <IconButton
          icon={BookmarkPlus}
          label={t('Save citation')}
          onClick={() => onCitation(color)}
        />
        {aiActions ? null : (
          <IconButton icon={MessageSquareQuote} label={t('Ask about this')} onClick={onAsk} />
        )}
      </div>

      {noteSource && (
        <AddToNote
          title={noteSource.title}
          markdown={quote}
          sourceUrl={noteSource.url}
          sourceId={noteSource.id}
        />
      )}
      {aiActions && (
        <div className="mt-1.5 flex items-center gap-1 border-t border-[var(--border)] pt-1.5">
          <Tooltip label={t('Ask about this')} side="bottom">
            <button
              type="button"
              aria-label={t('Ask about this')}
              onClick={onAsk}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-2.5 text-[12px] font-medium text-[var(--primary-foreground)] transition hover:opacity-90"
            >
              <MessageSquareQuote size={13} />
              {t('Ask')}
            </button>
          </Tooltip>
          {inlineAi.map(action => (
            <AiChip key={action.key} action={action} />
          ))}
          {overflowAi.length > 0 && (
            <IconButton
              icon={MoreHorizontal}
              label={t('More actions')}
              active={overflowOpen}
              onClick={() => setOverflowOpen(open => !open)}
            />
          )}
        </div>
      )}

      {overflowOpen && overflowAi.length > 0 && (
        <div className="mt-1 grid gap-0.5 border-t border-[var(--border)] pt-1">
          {overflowAi.map(action => (
            <button
              key={action.key}
              type="button"
              onClick={action.onClick}
              className="rounded-lg px-2 py-1.5 text-left text-[12px] text-[var(--foreground)] transition hover:bg-[var(--muted)]"
            >
              {action.title}
            </button>
          ))}
        </div>
      )}

      {noteOpen && (
        <div className="mt-1.5 border-t border-[var(--border)] pt-1.5">
          <p className="mb-1 line-clamp-2 px-1 text-[11px] italic text-[var(--muted-foreground)]">
            “{quote}”
          </p>
          <textarea
            autoFocus
            value={note}
            onChange={event => setNote(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                onNote(note, color)
              }
            }}
            rows={3}
            placeholder={t('Your note…')}
            className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-[12px] leading-relaxed text-[var(--foreground)] outline-none transition focus:border-[var(--ring)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--ring)_20%,transparent)]"
          />
          <div className="mt-1 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg px-2 py-1 text-[11px] text-[var(--muted-foreground)] transition hover:bg-[var(--muted)]"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              onClick={() => onNote(note, color)}
              className="rounded-lg bg-[var(--primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-foreground)] transition hover:opacity-90"
            >
              {t('Save note')}
            </button>
          </div>
        </div>
      )}
    </>
  )

  if (isMobile) {
    return (
      <div
        ref={ref}
        role="dialog"
        aria-label={t('Annotate selection')}
        style={{ transform: dragOffset ? `translateY(${dragOffset}px)` : undefined }}
        className="dt-reader-sheet fixed inset-x-0 bottom-0 z-[70] rounded-t-2xl border-t border-[var(--border)] bg-[var(--popover)] pb-[calc(env(safe-area-inset-bottom)+10px)] shadow-[0_-12px_40px_-16px_rgba(0,0,0,0.45)]"
      >
        <div
          data-testid="sheet-handle"
          aria-hidden
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerEnd}
          onPointerCancel={onHandlePointerEnd}
          className="flex cursor-grab touch-none justify-center pb-0.5 pt-2"
        >
          <span className="h-1.5 w-10 rounded-full bg-[var(--muted-foreground)]/40" />
        </div>
        <div
          data-scroll={expanded ? 'long' : 'short'}
          className={`px-2 ${expanded ? 'max-h-[60dvh] overflow-y-auto overscroll-contain' : ''}`}
        >
          {body}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t('Annotate selection')}
      style={{ left: position.left, top: position.top }}
      className="dt-reader-popover fixed z-[70] w-max max-w-[min(360px,92vw)] rounded-xl border border-[var(--border)] bg-[var(--popover)] p-1.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)]"
    >
      {body}
    </div>
  )
}

function IconButton({
  icon: Icon,
  label,
  onClick,
  active,
}: {
  icon: typeof Highlighter
  label: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <Tooltip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
          active
            ? 'bg-[var(--muted)] text-[var(--foreground)]'
            : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
        }`}
      >
        <Icon size={14} />
      </button>
    </Tooltip>
  )
}

function AiChip({ action }: { action: PopoverAiAction }) {
  return (
    <Tooltip label={action.title} side="bottom">
      <button
        type="button"
        aria-label={action.title}
        onClick={action.onClick}
        className="inline-flex h-7 items-center rounded-lg px-2 text-[12px] font-medium text-[var(--muted-foreground)] transition hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
      >
        {action.label}
      </button>
    </Tooltip>
  )
}

function swatchLabel(color: AnnotationColor): string {
  switch (color) {
    case 'green':
      return 'Green'
    case 'blue':
      return 'Blue'
    case 'pink':
      return 'Pink'
    case 'purple':
      return 'Purple'
    default:
      return 'Yellow'
  }
}
