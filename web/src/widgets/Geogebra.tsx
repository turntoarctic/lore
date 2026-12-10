import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { runGeoGebraCommand, type GeoGebraCommandAPI } from '@/utils/geogebra-commands'

interface GeogebraProps {
  script?: string
  /** 学习者操作用的画板：显示 GeoGebra 的工具栏和输入栏，标签可拖动。
   *  对于只需查看的、由导师绘制的图形则关闭。 */
  editable?: boolean
  payload?: GeogebraPayload
  title?: string
  className?: string
  width?: number
  height?: number
  perspective?: string
}

export interface GeogebraPayload {
  app_name?: 'geometry' | 'graphing' | '3d' | 'classic' | string
  commands: string[]
  show_axes?: boolean
  show_grid?: boolean
  view?: {
    x_min: number
    x_max: number
    y_min: number
    y_max: number
  }
}

declare global {
  interface Window {
    GGBApplet?: new (
      params: Record<string, unknown>,
      html5: boolean
    ) => {
      inject: (containerId: string) => void
    }
  }
}

const GGB_SCRIPT_SRC = 'https://www.geogebra.org/apps/deployggb.js'

// 页面上所有 Geogebra 实例共享的单一加载器。
// deployggb.js 体积约数 MB 且托管在 geogebra.org 的 CDN 上；只获取一次并
// 复用 window.GGBApplet 可以让后续 applet 加载更迅速。
let ggbLoader: Promise<void> | null = null

function loadGgbScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('window unavailable'))
  }
  if (window.GGBApplet) return Promise.resolve()
  if (ggbLoader) return ggbLoader

  ggbLoader = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GGB_SCRIPT_SRC}"]`)
    if (existing) {
      if (window.GGBApplet) {
        resolve()
        return
      }
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () => {
        ggbLoader = null
        reject(new Error('GeoGebra script failed to load'))
      })
      return
    }
    const script = document.createElement('script')
    script.src = GGB_SCRIPT_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      ggbLoader = null
      reject(new Error('GeoGebra script failed to load'))
    }
    document.head.appendChild(script)
  })

  return ggbLoader
}

// 智能体每行输出一条命令，并以 `#` 前缀标注人类可读的描述。
// evalCommand 一次只能执行一条命令，因此我们剔除注释和空行后按顺序执行其余命令。
function parseGgbCommands(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
}

let containerCounter = 0

const Geogebra: React.FC<GeogebraProps> = ({
  script = '',
  editable = false,
  payload,
  title,
  className = '',
  width = 760,
  height = 480,
  perspective,
}) => {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const containerIdRef = useRef<string>(`ggb-${++containerCounter}-${Date.now().toString(36)}`)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [commandErrors, setCommandErrors] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    // 此处先对 ref 做快照，让清理闭包看到的是 React 挂载时的同一个节点，
    // 而不是后续重渲染后 ref 指向的其他节点。
    const containerAtMount = containerRef.current
    setLoading(true)
    setError(null)
    setCommandErrors([])

    async function mount() {
      try {
        await loadGgbScript()
        if (cancelled) return
        if (!window.GGBApplet) {
          throw new Error('GGBApplet global missing after script load')
        }

        const commands = payload?.commands?.length
          ? payload.commands.map(String).filter(command => command.trim())
          : parseGgbCommands(script)
        const container = containerRef.current
        if (!container) return
        container.id = containerIdRef.current
        container.innerHTML = ''

        const applet = new window.GGBApplet(
          {
            appName: payload?.app_name || 'geometry',
            width,
            height,
            perspective,
            preventFocus: true,
            showToolBar: editable,
            showAlgebraInput: editable,
            showMenuBar: false,
            showResetIcon: !editable,
            enableLabelDrags: editable,
            enableShiftDragZoom: true,
            useBrowserForJS: false,
            // 这里传入的 api 让我们可以绕过全局对象，以命令式方式驱动 applet。
            // 我们逐条执行命令，这样某条坏命令不会中止其余命令。
            appletOnLoad: (
              api: GeoGebraCommandAPI & {
                setAxesVisible?: (x: boolean, y: boolean) => void
                setGridVisible?: (visible: boolean) => void
                setCoordSystem?: (xMin: number, xMax: number, yMin: number, yMax: number) => void
              }
            ) => {
              if (cancelled) return
              if (payload?.show_axes !== undefined)
                api.setAxesVisible?.(payload.show_axes, payload.show_axes)
              if (payload?.show_grid !== undefined) api.setGridVisible?.(payload.show_grid)
              const view = payload?.view
              if (view && api.setCoordSystem) {
                api.setCoordSystem(view.x_min, view.x_max, view.y_min, view.y_max)
              }
              const failures: string[] = []
              for (const cmd of commands) {
                try {
                  if (!runGeoGebraCommand(api, cmd)) {
                    failures.push(cmd)
                    console.warn('[ggb] evalCommand returned false', { cmd })
                  }
                } catch (err) {
                  failures.push(cmd)
                  console.warn('[ggb] evalCommand failed', { cmd, err })
                }
              }
              setLoading(false)
              if (!cancelled && failures.length > 0) {
                setCommandErrors(failures)
              }
            },
          },
          true
        )

        applet.inject(containerIdRef.current)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
          setLoading(false)
        }
      }
    }

    void mount()

    return () => {
      cancelled = true
      if (containerAtMount) {
        containerAtMount.innerHTML = ''
      }
    }
  }, [script, payload, width, height, editable, perspective])

  return (
    <div
      className={`my-4 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] ${className}`}
    >
      {title ? (
        <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-medium text-[var(--foreground)]">
          {title}
        </div>
      ) : null}
      {error ? (
        <div className="p-4 text-sm text-[var(--destructive,#dc2626)]">
          {t('Failed to load GeoGebra')}: {error}
        </div>
      ) : (
        <>
          {commandErrors.length > 0 ? (
            <div
              role="alert"
              className="border-b border-[var(--border)] bg-[var(--destructive,#dc2626)]/5 px-3 py-2 text-[12px] leading-relaxed text-[var(--destructive,#dc2626)]"
            >
              <span className="font-medium">
                {t('GeoGebra rejected {{count}} command(s)', {
                  count: commandErrors.length,
                })}
                :
              </span>
              <ul className="mt-1 list-inside list-disc">
                {commandErrors.map(cmd => (
                  <li key={cmd} className="truncate font-mono text-[11px]">
                    {cmd}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="relative" style={{ minHeight: height }}>
            {loading ? (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-[var(--muted-foreground)]">
                {t('Loading GeoGebra...')}
              </div>
            ) : null}
            <div ref={containerRef} className="ggb-applet-container" />
          </div>
        </>
      )}
    </div>
  )
}

export default Geogebra
