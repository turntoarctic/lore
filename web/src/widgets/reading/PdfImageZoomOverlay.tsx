import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'
import { loadPdfjs, outputScale, type PdfDocument } from '@/utils/pdfjs-loader'
import type { NormalisedBox } from '@/utils/pdf-page-geometry'
import { MAX_PAGE_CANVAS_PIXELS } from '@/utils/reading-zoom'
import Tooltip from '@/core/ui/Tooltip'

const MIN_ZOOM = 1
const MAX_ZOOM = 4

/**
 * 预览位图允许的最长边，单位为设备像素。
 *
 * 单边超过几千设备像素后画布便不再有用：预览以面板宽度展示并通过
 * CSS transform 放大，8192 设备像素已是 DPR 2 下最宽舞台的两倍多
 * （1600 CSS px × 2）。它也是部分较旧移动 GPU 的纹理上限，
 * 且远低于当前浏览器允许的每边 16384。
 *
 * 若不设上限，一张宽 2%、整页高的图片——合法的热区，因为它通过了
 * 0.3% 的面积阈值——仅在纵向就会请求一张十万像素高的位图。
 */
export const MAX_PREVIEW_CANVAS_AXIS = 8192

export interface PreviewCanvasPlan {
  /** 页面的渲染比例。 */
  scale: number
  /** 画布在舞台上的 CSS 尺寸。 */
  cssWidth: number
  cssHeight: number
  /** 位图的设备像素尺寸。 */
  width: number
  height: number
}

/**
 * 为单个图片矩形计算预览位图的尺寸。
 *
 * `requestedScale` 是图片期望的比例：足以让宽度填满舞台。又高又窄的
 * 矩形会让该比例变得巨大，因此缩小的是比例——绝不是矩形——直到位图
 * 同时满足页面阅读器的设备像素预算和 {@link MAX_PREVIEW_CANVAS_AXIS}。
 *
 * 缩小比例会连同位图一起缩小 CSS 盒，从而保证图片在 1:1 及其原始宽高比
 * 下依然清晰：预览只是更小，而不是被拉伸的缩略图，读者仍可缩放和平移。
 */
export interface PreviewStage {
  /** 舞台可显示的 CSS 像素数，已扣除其自身内边距。 */
  width: number
  height: number
}

export function previewCanvasPlan(
  regionWidth: number,
  regionHeight: number,
  requestedScale: number,
  dpr: number,
  stage?: PreviewStage
): PreviewCanvasPlan {
  const width = Math.max(1, regionWidth)
  const height = Math.max(1, regionHeight)
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  let requested = Number.isFinite(requestedScale) && requestedScale > 0 ? requestedScale : 1
  // 图片必须整体打开。只适配宽度曾让一张扫描页——一个整页图片热区——
  // 以 2.7 倍打开，只显示中间三分之一且无法缩小到 1 以下。
  // 舞台是"适配"的另一半。
  if (stage && stage.width > 0 && stage.height > 0) {
    requested = Math.min(requested, Math.min(stage.width / width, stage.height / height))
  }
  const deviceWidth = width * requested * ratio
  const deviceHeight = height * requested * ratio

  let fit = 1
  const area = deviceWidth * deviceHeight
  if (area > MAX_PAGE_CANVAS_PIXELS) {
    fit = Math.sqrt(MAX_PAGE_CANVAS_PIXELS / area)
  }
  const longest = Math.max(deviceWidth, deviceHeight)
  if (longest * fit > MAX_PREVIEW_CANVAS_AXIS) {
    fit = MAX_PREVIEW_CANVAS_AXIS / longest
  }

  const scale = requested * fit
  // 先对 CSS 盒取整再据此推导位图：画布只会比适配尺寸更小，
  // 绝不会因取整超出上限一步。
  const cssWidth = Math.max(1, Math.floor(width * scale))
  const cssHeight = Math.max(1, Math.floor(height * scale))
  return {
    scale,
    cssWidth,
    cssHeight,
    width: Math.max(1, Math.floor(cssWidth * ratio)),
    height: Math.max(1, Math.floor(cssHeight * ratio)),
  }
}

export interface PdfImageZoomOverlayProps {
  doc: PdfDocument
  locator: number
  /** 页面归一化坐标中的图片矩形。 */
  box: NormalisedBox
  onClose: () => void
}

/**
 * 单张图片的全屏预览。
 *
 * 只渲染图片的矩形——比例足够高，画布在读者进一步放大之前就保持清晰
 * ——因此在 600 页的扫描件上打开一张缩略图只需一次小型渲染，
 * 而不是整页位图。进一步放大使用 CSS transform：位图已持有比放大视图
 * 所需更多的像素。
 */
export function PdfImageZoomOverlay({ doc, locator, box, onClose }: PdfImageZoomOverlayProps) {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{
    pointer: number
    x: number
    y: number
    panX: number
    panY: number
  } | null>(null)
  const suppressStageClickRef = useRef(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })

  useEffect(() => {
    let cancelled = false
    let renderTask: { cancel: () => void } | null = null

    ;(async () => {
      const page = await doc.getPage(locator)
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      const base = page.getViewport({ scale: 1 })
      const regionWidth = Math.max(1, (box.x1 - box.x0) * base.width)
      const regionHeight = Math.max(1, (box.y1 - box.y0) * base.height)
      const target = Math.min(1600, Math.max(480, window.innerWidth * 0.82))
      // 至少按 1.5 倍渲染，让窄图片看起来仍是预览而非被拉伸的缩略图。
      // 当该请求会要求超出页面阅读器预算或单轴上限的位图时，
      // `previewCanvasPlan` 会再降低比例——否则合法的宽 2%、整页高热区
      // 会分配数百 MiB 内存。
      const requestedScale = Math.max(1.5, target / regionWidth)
      const dpr = outputScale()
      const stage = stageRef.current?.getBoundingClientRect()
      const plan = previewCanvasPlan(
        regionWidth,
        regionHeight,
        requestedScale,
        dpr,
        stage && stage.width > 0 && stage.height > 0
          ? { width: stage.width - 32, height: stage.height - 72 }
          : {
              width: window.innerWidth * 0.86,
              height: window.innerHeight * 0.72,
            }
      )
      canvas.width = plan.width
      canvas.height = plan.height
      canvas.style.width = `${plan.cssWidth}px`
      canvas.style.height = `${plan.cssHeight}px`
      const viewport = page.getViewport({ scale: plan.scale })
      const shiftX = -box.x0 * base.width * plan.scale * dpr
      const shiftY = -box.y0 * base.height * plan.scale * dpr
      renderTask = page.render({
        canvas,
        viewport,
        transform: [dpr, 0, 0, dpr, shiftX, shiftY],
      })
      await (renderTask as unknown as { promise: Promise<void> }).promise
      if (!cancelled) setStatus('ready')
    })().catch(() => {
      if (!cancelled) setStatus('error')
    })

    return () => {
      cancelled = true
      try {
        renderTask?.cancel()
      } catch {
        // 已结束。
      }
    }
  }, [doc, locator, box.x0, box.y0, box.x1, box.y1])

  // 滚轮缩放需要非被动监听器：React 以被动方式附加滚轮处理器，
  // 其中的 `preventDefault` 只会记录警告，遮罩背后的页面仍会滚动。
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      setZoom(current =>
        Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * Math.exp(-event.deltaY * 0.0015)))
      )
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [])

  // 遮罩打开期间焦点应属于它。没有这一步，触发元素（对话框背后的热区
  // 按钮）会保持焦点，⌘+/− 和方向键就会作用于读者正在看的模态框下面的
  // 页面。关闭时焦点归还给先前聚焦的元素。
  const dialogRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.focus({ preventScroll: true })
    return () => previous?.focus?.({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // 仅靠 `preventDefault` 无法阻止阅读器自身的 Escape 处理：
        // 两个监听器都在 `window` 上，从捕获阶段监听器阻止传播，
        // 才能真正做到一次 Escape 只关闭本遮罩而不退出学习模式。
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('Image preview')}
      // 可聚焦以便遮罩能持有焦点；`-1` 使其自身不进入 Tab 顺序。
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-black/85 outline-none"
      onClick={onClose}
    >
      <div
        className="flex shrink-0 items-center justify-end gap-1 px-3 py-2 text-white/90"
        onClick={event => event.stopPropagation()}
      >
        <span className="mr-auto text-[12px] tabular-nums text-white/60">
          {t('Page {{n}}', { n: locator })}
          <span className="ml-2 text-white/40">{t('Drag to pan, scroll to zoom')}</span>
        </span>
        <Tooltip label={t('Zoom out')}>
          <button
            type="button"
            aria-label={t('Zoom out')}
            onClick={() => setZoom(current => Math.max(MIN_ZOOM, current / 1.3))}
            className="inline-flex size-7 items-center justify-center rounded-lg transition hover:bg-white/15"
          >
            <ZoomOut size={15} />
          </button>
        </Tooltip>
        <Tooltip label={t('Zoom in')}>
          <button
            type="button"
            aria-label={t('Zoom in')}
            onClick={() => setZoom(current => Math.min(MAX_ZOOM, current * 1.3))}
            className="inline-flex size-7 items-center justify-center rounded-lg transition hover:bg-white/15"
          >
            <ZoomIn size={15} />
          </button>
        </Tooltip>
        <Tooltip label={t('Reset zoom')}>
          <button
            type="button"
            aria-label={t('Reset zoom')}
            onClick={() => {
              setZoom(1)
              setPan({ x: 0, y: 0 })
            }}
            className="inline-flex size-7 items-center justify-center rounded-lg transition hover:bg-white/15"
          >
            <RotateCcw size={15} />
          </button>
        </Tooltip>
        <Tooltip label={t('Close')}>
          <button
            type="button"
            aria-label={t('Close')}
            onClick={onClose}
            className="inline-flex size-7 items-center justify-center rounded-lg transition hover:bg-white/15"
          >
            <X size={15} />
          </button>
        </Tooltip>
      </div>

      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-4 pb-4"
        // 只有落在图片上的点击才是"非关闭"；点击其周围空舞台会关闭遮罩，
        // 这正是背景层所承诺的行为。在这里阻止所有点击会让周围区域失效，
        // Escape 成为唯一的退出方式。
        onClick={event => {
          if (suppressStageClickRef.current || event.target !== event.currentTarget) {
            event.stopPropagation()
          }
          suppressStageClickRef.current = false
        }}
        onPointerDown={event => {
          if (event.button !== 0) return
          // 指针捕获会把后续点击重定向到舞台。记住图片上的按压，
          // 防止它们意外关闭预览。
          suppressStageClickRef.current = event.target !== event.currentTarget
          dragRef.current = {
            pointer: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            panX: pan.x,
            panY: pan.y,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const drag = dragRef.current
          if (!drag || drag.pointer !== event.pointerId) return
          if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3) {
            suppressStageClickRef.current = true
          }
          setPan({
            x: drag.panX + event.clientX - drag.x,
            y: drag.panY + event.clientY - drag.y,
          })
        }}
        onPointerUp={event => {
          if (dragRef.current?.pointer !== event.pointerId) return
          dragRef.current = null
          event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onPointerCancel={() => {
          dragRef.current = null
        }}
        style={{ cursor: zoom > 1 ? 'grab' : 'default', touchAction: 'none' }}
      >
        {status === 'loading' && (
          <span className="flex items-center gap-2 text-[12px] text-white/60">
            <Loader2 size={14} className="animate-spin" />
            {t('Loading image…')}
          </span>
        )}
        {status === 'error' && (
          <span className="text-[12px] text-white/60">
            {t('This image could not be rendered.')}
          </span>
        )}
        <canvas
          ref={canvasRef}
          className="rounded-[6px] bg-white shadow-2xl"
          style={{
            display: status === 'ready' ? 'block' : 'none',
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        />
      </div>
    </div>
  )
}
