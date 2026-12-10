/** Mermaid 图表渲染(参照 DeepTutor Mermaid.tsx 结构,Lore 命名):
 *  流式期间源码不稳定,600ms 防抖后再渲染;主题色取自当前 CSS 变量,
 *  每次渲染重读,跟随主题切换;失败时给出错误卡 + 可展开源码。 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

type MermaidModule = (typeof import("mermaid"))["default"];

let mermaidLoader: Promise<MermaidModule> | null = null;

function loadMermaid() {
  if (!mermaidLoader) {
    mermaidLoader = import("mermaid").then((module) => module.default);
  }
  return mermaidLoader;
}

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function themeVariablesFromCss() {
  return {
    primaryColor: cssVar("--card", "#ffffff"),
    primaryTextColor: cssVar("--foreground", "#1f1d1b"),
    primaryBorderColor: cssVar("--border", "#dbd4c8"),
    lineColor: cssVar("--muted-foreground", "#6b655f"),
    secondaryColor: cssVar("--muted", "#ece7dd"),
    tertiaryColor: cssVar("--background", "#faf9f6"),
    textColor: cssVar("--foreground", "#1f1d1b"),
    mainBkg: cssVar("--card", "#ffffff"),
  };
}

const DEBOUNCE_MS = 600;
let diagramId = 0;

export default function MermaidDiagram({ chart }: { chart: string }) {
  const { t } = useTranslation();
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stable, setStable] = useState(false);
  const [id] = useState(() => `ly-mermaid-${++diagramId}`);
  const lastChartRef = useRef(chart);

  useEffect(() => {
    lastChartRef.current = chart;
    setStable(false);
    const timer = window.setTimeout(() => {
      if (lastChartRef.current === chart) setStable(true);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [chart]);

  useEffect(() => {
    if (!stable) return;
    let cancelled = false;
    const render = async () => {
      if (!chart.trim()) return;
      try {
        const mermaid = await loadMermaid();
        mermaid.initialize({
          startOnLoad: false,
          theme: "base",
          securityLevel: "strict",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
          flowchart: { useMaxWidth: true, htmlLabels: false, curve: "basis" },
          themeVariables: themeVariablesFromCss(),
        });
        document.getElementById(id)?.remove();
        document.getElementById(`d${id}`)?.remove();
        const { svg: rendered } = await mermaid.render(id, chart.trim());
        if (!cancelled) {
          setSvg(rendered);
          setError(null);
        }
      } catch (err) {
        document.getElementById(id)?.remove();
        document.getElementById(`d${id}`)?.remove();
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("chat.diagram_failed"));
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [stable, chart, id, t]);

  if (error) {
    return (
      <div className="my-4 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
        <p className="mb-2 text-sm font-medium text-destructive">{t("chat.diagram_error")}</p>
        <pre className="whitespace-pre-wrap text-xs text-destructive/80">{error}</pre>
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">{t("chat.diagram_source")}</summary>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-muted p-2 text-xs">{chart}</pre>
        </details>
      </div>
    );
  }

  if (!stable && !svg) {
    return (
      <div className="my-4 rounded-xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
        {t("chat.diagram_rendering")}
      </div>
    );
  }

  return (
    <div className="my-6 flex justify-center overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />
  );
}
