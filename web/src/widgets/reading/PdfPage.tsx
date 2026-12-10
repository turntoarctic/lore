import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadPdfjs, outputScale, type PdfDocument } from '@/utils/pdfjs-loader'
import type { AnnotationItem } from '@/utils/reading-api'
import {
  extractPdfPageLinks,
  resolveInternalPdfLinkLocator,
  type PdfDestinationDocument,
  type PdfInternalLink,
  type PdfPageLink,
} from '@/utils/pdf-links'
import {
  cropLayout,
  measurePageInkBox,
  pageImageBoxes,
  type NormalisedBox,
} from '@/utils/pdf-page-geometry'
import { canvasPixelRatio } from '@/utils/reading-zoom'
import { AnnotationLayer } from './AnnotationLayer'

export interface PdfPageProps {
  doc: PdfDocument
  locator: number
  /** 页面应占据的 CSS 宽度；高度按页面宽高比确定。 */
  width: number
  /** 实际页面测量之前的占位宽高比（高/宽）。 */
  fallbackRatio: number
  /** 页面远离视口时为 false——以此限制内存占用。 */
  active: boolean
  /**
   * 页面在附近时保留 pdf.js 的解析副本，即使不在画布上：
   * 回滚一两页时直接重绘而无需重新解析。更远则交还。默认为 ``active``。
   */
  retain?: boolean
  annotations: AnnotationItem[]
  highlightedAnnotationId?: string | null
  /** 来自 `reader_goto` 的临时高亮，以归一化矩形表示。 */
  flashRects?: Array<[number, number, number, number]>
  onAnnotationClick?: (annotation: AnnotationItem) => void
  /** 裁掉页面自身的白色侧边距，使文本块填满面板。 */
  cropMargins?: boolean
  /** 预先测量的墨迹盒，用于在首次绘制时正确布局页面。 */
  initialInkBox?: NormalisedBox | null
  /**
   * 上报本页可见条带覆盖整页的比例，使阅读器能从屏幕上的实际尺寸
   * 计算"一步缩放"。上报附带定位符标记：多个页面同时挂载，
   * 邻近页面的比例绝不能顶替正在阅读的页面。
   */
  onCropRatio?: (locator: number, ratio: number) => void
  /** 上报读者点击的图片，使用页面归一化坐标。 */
  onImageClick?: (locator: number, box: NormalisedBox) => void
  /** 读者点击 PDF 内部链接时跳转到另一页。 */
  onInternalLinkClick?: (targetLocator: number) => void
  /**
   * 墨迹与图片测量的缓存键：切换资料后页面绝不能显示上一个资料的裁剪。
   */
  inkKey?: string
}

/** 尺寸调整稳定后，唯一一次最终重绘前的防抖时长。 */
const FINAL_REPAINT_DELAY_MS = 150
/** 由 React（而非 pdf.js）设置在文本层根节点上的样式。 */
const REACT_OWNED_TEXT_STYLES = new Set([
  '--total-scale-factor',
  'pointer-events',
  'width',
  'height',
])

function copyPdfjsRootMetadata(source: HTMLElement, target: HTMLElement) {
  for (let index = 0; index < source.style.length; index += 1) {
    const name = source.style.item(index)
    if (!name || REACT_OWNED_TEXT_STYLES.has(name)) continue
    target.style.setProperty(
      name,
      source.style.getPropertyValue(name),
      source.style.getPropertyPriority(name)
    )
  }
  for (const attribute of source.attributes) {
    if (!attribute.name.startsWith('data-')) continue
    target.setAttribute(attribute.name, attribute.value)
  }
}

/**
 * 单个渲染的 PDF 页面：画布、可选择的文本层、标注覆盖层。
 *
 * 渲染以 `active` 为闸门，且每个 effect 都取消进行中的工作：长文档滚动时
 * 页面的挂载与卸载快于 pdf.js 的完成速度——不取消的话，已滚离页面的
 * 画布仍在解码，迟到的 `render` 可能覆盖较新的结果。
 *
 * 页面在非活动时保留其测量高度，因此停用它不会使滚动容器塌缩、
 * 猛拽读者的位置。
 */
/** 读者是否刚完成了一次非空的拖拽选择。 */
function hasActiveTextSelection(): boolean {
  if (typeof window === 'undefined') return false
  const selection = window.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim().length > 0)
}

/** 让 pdf.js 释放页面的已解码图片和操作符列表。 */
function releasePage(doc: PdfDocument, locator: number) {
  void doc
    .getPage(locator)
    .then(page => page.cleanup())
    .catch(() => undefined)
}

export function PdfPage({
  doc,
  locator,
  width,
  fallbackRatio,
  active,
  retain = active,
  annotations,
  highlightedAnnotationId,
  flashRects,
  onAnnotationClick,
  cropMargins = false,
  initialInkBox,
  onCropRatio,
  onImageClick,
  onInternalLinkClick,
  inkKey = `${doc ? 'doc' : 'none'}:${locator}`,
}: PdfPageProps) {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textLayerRef = useRef<HTMLDivElement | null>(null)
  // 本页是否曾绘制过，以便只交还这些页面。
  const renderedRef = useRef(false)
  const paintedLayoutRef = useRef<string | null>(null)
  const [ratio, setRatio] = useState<number | null>(null)
  const [baseWidth, setBaseWidth] = useState(0)
  const [canvasFailed, setCanvasFailed] = useState(false)
  const [textFailed, setTextFailed] = useState(false)

  // 本页的墨迹是否曾测量过。测量即解析页面，因此测过但从未绘制的页面
  // 与已渲染页面一样持有 pdf.js 的解码副本，也必须交还。
  const measuredRef = useRef(false)
  // 同理，针对图片热区来源的操作符列表。
  const picturesMeasuredRef = useRef(false)
  // 同理，针对通过 `getAnnotations` 读取的链接标注。
  const linksMeasuredRef = useRef(false)
  // `undefined` 表示"尚未测量"；`null` 表示"已测量，无可裁剪"。
  // 绘制等待测量结果，避免页面先按全宽绘制一次、再按裁剪宽度绘制一次。
  const [inkState, setInkState] = useState<{
    key: string
    box: NormalisedBox | null
  } | null>(
    initialInkBox === undefined
      ? null
      : { key: inkKey, box: initialInkBox }
  )
  const inkBox = !cropMargins ? null : inkState?.key === inkKey ? inkState.box : undefined
  // "尚未测量"是独立状态，不等同于"已测量、无可裁剪"：过去两者都解析为
  // 未裁剪布局，导致绘制 effect 在测量前执行一次、测量后又执行一次
  // ——每页画两次，裁剪生效时还是两种不同宽度。
  const awaitingInk = cropMargins && inkBox === undefined
  const [imageState, setImageState] = useState<{
    key: string
    boxes: NormalisedBox[]
  } | null>(null)
  const imageBoxes = imageState?.key === inkKey ? imageState.boxes : []
  const [linkState, setLinkState] = useState<{
    key: string
    links: PdfPageLink[]
  } | null>(null)
  const pageLinks = active && linkState?.key === inkKey ? linkState.links : []

  const pageRatio = ratio ?? fallbackRatio
  const layout = useMemo(
    () => cropLayout(width, pageRatio, cropMargins ? (inkBox ?? null) : null),
    [width, pageRatio, cropMargins, inkBox]
  )

  // 该条带显示页面内容的比例。仅在本页活动时上报：每页测量自己的边距，
  // 缩放步进必须从读者眼前的内容出发。
  //
  // 在所有模式下都上报，而不仅限于裁剪时：整页绘制的页面显示的是全部
  // 内容，比例为 1。残留上一次文字模式的比例会让切换到 Fit page 后的
  // 第一次"+"用一个已不在屏幕上的裁剪值去除适配比例——得到 1250px
  // 而不是 750px。
  //
  // 比例需附带定位符，因为渲染窗口同样持有邻近页面：无标记的上报会让
  // 最后稳定的那个页面决定步进大小。
  useEffect(() => {
    if (!active || !onCropRatio) return
    onCropRatio(locator, layout.visibleWidth / layout.fullWidth)
  }, [active, locator, layout.visibleWidth, layout.fullWidth, onCropRatio])

  // -- 墨迹盒 ---------------------------------------------------------------

  // 仅在渲染窗口内测量。`PdfDocumentView` 会为每个定位符挂载一个页面，
  // 若在挂载时测量，600 页的文档一旦以 Fit text 打开就会启动一次草稿渲染
  // ——昂贵的工作只属于可见或即将可见的页面。
  const shouldMeasureInk = cropMargins && (active || retain)

  useEffect(() => {
    if (!shouldMeasureInk) return
    let cancelled = false
    // 在 await 之前先标记：`getPage` 一调用就会为墨迹解析页面，
    // 下方的清理必须交还那些测过但从未绘制的页面。
    measuredRef.current = true
    ;(async () => {
      const page = await doc.getPage(locator)
      if (cancelled) return
      const box = await measurePageInkBox(page, inkKey)
      if (!cancelled) setInkState({ key: inkKey, box })
    })().catch(() => {
      if (!cancelled) setInkState({ key: inkKey, box: null })
    })
    return () => {
      cancelled = true
    }
  }, [doc, locator, inkKey, shouldMeasureInk])

  // -- 图片 -----------------------------------------------------------------

  // 与墨迹测量相同的渲染窗口，理由相同：读取页面的操作符列表即解析页面，
  // 而 `PdfDocumentView` 为每个定位符挂载一页，若在挂载时执行，600 页文档
  // 打开时就要读取 600 份操作符列表。图片在所有适配模式下都适用，
  // 因此没有裁剪可以设闸——但渲染窗口过宽：`getOperatorList` 会在 worker
  // 中运行自己的 intent，把页面上每张图片按全分辨率解码，并保存在主线程
  // 直到页面被清理。对整个保留窗口这样做会一次性解码十三页的图片，
  // 超出可见位图所遵守的画布预算。反正只有正在阅读的页面可被点击，
  // 因此只测量它。
  const shouldMeasurePictures = active

  useEffect(() => {
    if (!shouldMeasurePictures) return
    let cancelled = false
    // 在 await 之前先标记：`getPage` 会解析页面，测过但从未绘制的页面
    // 仍持有 pdf.js 的副本，必须交还。
    picturesMeasuredRef.current = true
    ;(async () => {
      const pdfjs = await loadPdfjs()
      const page = await doc.getPage(locator)
      if (cancelled) return
      const boxes = await pageImageBoxes(
        page,
        pdfjs.OPS as unknown as Record<string, number> | undefined
      )
      if (!cancelled) setImageState({ key: inkKey, boxes })
    })().catch(() => {
      // 无法读取操作符的页面视作没有热区。
      if (!cancelled) setImageState({ key: inkKey, boxes: [] })
    })
    return () => {
      cancelled = true
    }
  }, [doc, locator, inkKey, shouldMeasurePictures])

  // -- PDF 内嵌链接 ----------------------------------------------------------

  useEffect(() => {
    if (!active) return
    let cancelled = false
    linksMeasuredRef.current = true
    ;(async () => {
      const page = await doc.getPage(locator)
      if (cancelled) return
      const links = await extractPdfPageLinks(page)
      if (!cancelled) setLinkState({ key: inkKey, links })
    })().catch(() => {
      if (!cancelled) setLinkState({ key: inkKey, links: [] })
    })
    return () => {
      cancelled = true
    }
  }, [active, doc, locator, inkKey])

  const textScale = baseWidth > 0 ? layout.fullWidth / baseWidth : 1
  const paintKey = `${layout.fullWidth}:${layout.visibleWidth}:${layout.fullHeight}:${layout.offsetX}`

  useEffect(() => {
    if (!active || width <= 0) return
    let cancelled = false
    let renderTask: { cancel: () => void } | null = null
    let cancelSchedule: (() => void) | null = null

    ;(async () => {
      try {
        const page = await doc.getPage(locator)
        renderedRef.current = true
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        if (base.width > 0) {
          setRatio(base.height / base.width)
          setBaseWidth(base.width)
        }

        const paintCanvas = async () => {
          const canvas = canvasRef.current
          if (!canvas) return
          if (awaitingInk) return
          try {
            const viewport = page.getViewport({ scale: layout.fullWidth / base.width })
            // 位图只承载可见条带，页面按裁掉的边距向左平移绘制。
            // 用预算钳制本页自己的位图：调用方按第 1 页的宽高比钳制的是
            // *共享*宽度，因此自身比例更高的页面仍可能请求超出预算的位图
            // ——浏览器会将其丢弃为空白页而不是报错。比例给了，CSS 盒没给，
            // 因此各页的布局宽度保持一致。
            const dpr = canvasPixelRatio(layout.visibleWidth, layout.fullHeight, outputScale())
            canvas.width = Math.max(1, Math.floor(layout.visibleWidth * dpr))
            canvas.height = Math.max(1, Math.floor(layout.fullHeight * dpr))
            canvas.style.width = `${layout.visibleWidth}px`
            canvas.style.height = `${layout.fullHeight}px`
            const shiftX = -layout.offsetX * dpr
            // 只传 `canvas`，绝不与 `canvasContext` 同用：pdf.js 文档说明
            // context 参数是向后兼容、需要 `canvas: null`，
            // 两者同传是不受支持的组合。
            renderTask = page.render({
              canvas,
              viewport,
              transform: dpr !== 1 || layout.offsetX ? [dpr, 0, 0, dpr, shiftX, 0] : undefined,
            })
            await (renderTask as unknown as { promise: Promise<void> }).promise
            if (cancelled) return
            paintedLayoutRef.current = paintKey
            setCanvasFailed(false)
          } catch (error) {
            // pdf.js 在任务被取消时抛出 RenderingCancelledException——
            // 这是滚动时的正常路径，而非需要上报的失败。
            const name = (error as { name?: string } | null)?.name ?? ''
            if (!cancelled && name !== 'RenderingCancelledException') {
              setCanvasFailed(true)
            }
          }
        }

        if (paintedLayoutRef.current == null) {
          void paintCanvas()
        } else if (paintedLayoutRef.current !== paintKey) {
          // 调整尺寸：保留 CSS 缩放的位图直到宽度稳定，
          // 然后按最终尺寸重绘一次。
          const handle = window.setTimeout(() => void paintCanvas(), FINAL_REPAINT_DELAY_MS)
          cancelSchedule = () => window.clearTimeout(handle)
        }
      } catch (error) {
        // pdf.js 在任务被取消时抛出 RenderingCancelledException——这是
        // 滚动时的正常路径，而非需要上报的失败。
        const name = (error as { name?: string } | null)?.name ?? ''
        if (!cancelled && name !== 'RenderingCancelledException') {
          setCanvasFailed(true)
          setTextFailed(true)
        }
      }
    })()

    return () => {
      cancelled = true
      cancelSchedule?.()
      try {
        renderTask?.cancel()
      } catch {
        // 已结束。
      }
    }
  }, [active, doc, locator, width, layout, awaitingInk, paintKey])

  // 每个活动期只构建一次文本层，与位图完成与否无关。
  // 尺寸调整只改变 --total-scale-factor。
  useEffect(() => {
    const container = textLayerRef.current
    if (!active || !container) return

    let cancelled = false
    let textLayer: { cancel: () => void } | null = null
    container.replaceChildren()
    const buildTextLayer = async () => {
      try {
        const [pdfjs, page] = await Promise.all([loadPdfjs(), doc.getPage(locator)])
        renderedRef.current = true
        if (cancelled) return
        const textContent = await page.getTextContent()
        if (cancelled) return

        const staged = document.createElement('div')
        staged.className = 'textLayer'
        staged.style.setProperty('--total-scale-factor', '1')
        const layer = new pdfjs.TextLayer({
          textContentSource: textContent,
          container: staged,
          viewport: page.getViewport({ scale: 1 }),
        })
        textLayer = layer
        await layer.render()
        if (cancelled) return

        copyPdfjsRootMetadata(staged, container)
        container.replaceChildren(...staged.childNodes)
        setTextFailed(false)
      } catch (error) {
        const name = (error as { name?: string } | null)?.name ?? ''
        if (!cancelled && name !== 'AbortException') setTextFailed(true)
      }
    }

    void buildTextLayer()

    return () => {
      cancelled = true
      try {
        textLayer?.cancel()
      } catch {
        // 已结束。
      }
    }
  }, [active, doc, locator])

  // 页面滚远时释放画布位图。否则 600 页的文档会累积其显示过的每一页。
  useEffect(() => {
    if (active) return
    paintedLayoutRef.current = null
    const canvas = canvasRef.current
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
    textLayerRef.current?.replaceChildren()
  }, [active])

  // 位图只是一半：pdf.js 会保留每页已解码的图片与操作符列表，直到被
  // 明确要求释放——扫描件每页可达数十 MB。
  useEffect(() => {
    // `cleanup` 会等被取消的渲染结束再释放。
    // 只针对绘制过的页面：对其余页面调用反而会把它们加载进来。
    if (
      retain ||
      !(
        renderedRef.current ||
        measuredRef.current ||
        picturesMeasuredRef.current ||
        linksMeasuredRef.current
      )
    )
      return
    releasePage(doc, locator)
  }, [retain, doc, locator])

  useEffect(
    () => () => {
      paintedLayoutRef.current = null
      if (
        renderedRef.current ||
        measuredRef.current ||
        picturesMeasuredRef.current ||
        linksMeasuredRef.current
      )
        releasePage(doc, locator)
    },
    [doc, locator]
  )

  const pageAnnotations = useMemo(
    () => annotations.filter(a => a.locator === locator),
    [annotations, locator]
  )

  const linkScope = useRef<AbortController | null>(null)
  useEffect(() => {
    const scope = new AbortController()
    linkScope.current = scope
    return () => scope.abort()
  }, [doc, locator, active])

  const handleInternalLink = (link: PdfInternalLink) => {
    const scope = linkScope.current
    if (!onInternalLinkClick || !scope || scope.signal.aborted) return
    void resolveInternalPdfLinkLocator(
      doc as unknown as PdfDestinationDocument,
      link,
      locator
    ).then(targetLocator => {
      if (!scope.signal.aborted && targetLocator !== null) onInternalLinkClick(targetLocator)
    })
  }

  return (
    <div
      data-reader-unit={locator}
      data-page-width={layout.fullWidth}
      data-page-offset-x={layout.offsetX}
      className="relative mx-auto shrink-0 overflow-hidden rounded-[10px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.10),0_8px_24px_-12px_rgba(0,0,0,0.18)] ring-1 ring-black/[0.06]"
      style={{ width: layout.visibleWidth, height: layout.fullHeight }}
    >
      {/* 整页坐标位于此处；上方的裁剪层修剪边距。 */}
      <div
        className="absolute top-0"
        // 显式高度：所有子元素都是绝对定位，缺少它这个表面会塌缩，
        // 标注覆盖层（inset-0）随之塌缩。
        style={{
          left: -layout.offsetX,
          top: 0,
          width: layout.fullWidth,
          height: layout.fullHeight,
        }}
      >
        <canvas
          ref={canvasRef}
          className="absolute block"
          // 位图只承载可见条带，因此其起点为该条带在页面内的起始位置。
          style={{
            left: layout.offsetX,
            top: 0,
            width: layout.visibleWidth,
            height: layout.fullHeight,
          }}
        />
        {/*
        图片热区位于文本层之下，而非其上。

        页面到达 DOM 时已是一张位图，点击目标只能是一个定位盒。把该盒放在
        文本层之上（DOM 顺序的默认结果）意味着一份 OCR 扫描件——一张覆盖
        整页的图片——会在每个字上都放一个按钮：文本选择、高亮和已有标注
        全部失灵。放到下层后，文本层保留指针，热区只看到从文本间隙落下的
        点击。铺满整页的盒子出于同样原因在几何层中被丢弃。
      */}
        {onImageClick && imageBoxes.length > 0 && (
          <div className="pointer-events-none absolute inset-0">
            {imageBoxes.map((box, index) => (
              <button
                key={`image-${index}`}
                type="button"
                aria-label={t('Zoom image')}
                // 不加 `onMouseUp` 防护：结束在图片上的选择必须仍能到达
                // 阅读器，否则跨图片拖拽会丢失引文。打开查看器的是 click。
                onClick={event => {
                  event.stopPropagation()
                  onImageClick(locator, box)
                }}
                className="pointer-events-auto absolute cursor-zoom-in rounded-[3px] transition hover:bg-black/[0.05] hover:ring-1 hover:ring-[var(--primary)]/40"
                style={{
                  left: `${box.x0 * 100}%`,
                  top: `${box.y0 * 100}%`,
                  width: `${(box.x1 - box.x0) * 100}%`,
                  height: `${(box.y1 - box.y0) * 100}%`,
                }}
              />
            ))}
          </div>
        )}
        <div
          ref={textLayerRef}
          className="textLayer absolute left-0 top-0 [&_span]:pointer-events-auto"
          // 只有文本 span 接收指针事件；间隙必须能触达图片热区。
          style={
            {
              width: layout.fullWidth,
              height: layout.fullHeight,
              pointerEvents: 'none',
              '--total-scale-factor': String(textScale),
            } as CSSProperties
          }
        />
        {pageLinks.length > 0 && (
          <div className="pointer-events-none absolute inset-0" data-pdf-link-layer>
            {pageLinks.map(link =>
              link.boxes.map((box, boxIndex) => {
                const boxStyle: CSSProperties = {
                  left: `${box.x0 * 100}%`,
                  top: `${box.y0 * 100}%`,
                  width: `${(box.x1 - box.x0) * 100}%`,
                  height: `${(box.y1 - box.y0) * 100}%`,
                }
                const boxClass =
                  'pointer-events-auto absolute block cursor-pointer rounded-[2px] transition-colors hover:bg-[var(--primary)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]'
                if (link.kind === 'external') {
                  return (
                    <a
                      key={`${link.id}-${boxIndex}`}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      draggable={false}
                      aria-label={link.url}
                      onClick={event => {
                        if (hasActiveTextSelection()) {
                          event.preventDefault()
                          return
                        }
                        event.stopPropagation()
                      }}
                      className={boxClass}
                      style={boxStyle}
                    />
                  )
                }
                return (
                  <button
                    key={`${link.id}-${boxIndex}`}
                    type="button"
                    aria-label={t('Link')}
                    onClick={event => {
                      if (hasActiveTextSelection()) return
                      event.stopPropagation()
                      handleInternalLink(link)
                    }}
                    className={boxClass}
                    style={boxStyle}
                  />
                )
              })
            )}
          </div>
        )}
        <AnnotationLayer
          annotations={pageAnnotations}
          highlightedAnnotationId={highlightedAnnotationId}
          flashRects={flashRects}
          onAnnotationClick={onAnnotationClick}
        />
      </div>
      {!active && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="font-mono text-[11px] text-black/25">{locator}</span>
        </div>
      )}
      {canvasFailed && textFailed && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/90 px-6 text-center">
          <span className="text-[12px] text-[var(--muted-foreground)]">
            {t('This page could not be rendered.')}
          </span>
        </div>
      )}
    </div>
  )
}
