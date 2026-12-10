import { useTranslation } from "react-i18next";
import type { StreamEvent } from "@/modules/chat/model/protocol";
import { apiUrl } from "@/utils/api";
import ImagePreview from "@/widgets/chat/preview/previewers/ImagePreview";
import { useBinarySource } from "@/widgets/chat/preview/previewers/useBinarySource";
import { presentedPagesFromSources, type PresentedPage } from "@/utils/mastery-source-pages";

type Page = PresentedPage;

function presentedPages(events: StreamEvent[], placed: ReadonlySet<string>): Page[] {
  const pages = new Map<string, Page>();
  for (const event of events) {
    if (event.type !== "sources" || !["chat", "mastery_path"].includes(event.source)) continue;
    for (const page of presentedPagesFromSources(event.metadata.sources)) {
      // 已在其工具调用处展示过的页面不再重复堆叠在下方。
      if (!placed.has(page.preview_url)) pages.set(page.preview_url, page);
    }
  }
  return [...pages.values()].slice(0, 12);
}

function SourcePage({ page }: { page: Page }) {
  const { t } = useTranslation();
  const state = useBinarySource(apiUrl(page.preview_url), "image/png");
  const url = state.kind === "ready" ? state.objectUrl : null;
  return <figure className="my-3 rounded-lg border border-[var(--border)] p-2">
    <figcaption className="mb-2 break-words text-xs text-[var(--muted-foreground)]">{page.title}</figcaption>
    {url ? <div className="h-96 w-full"><ImagePreview url={url} filename={page.title} /></div>
      : <p role="status" className="text-sm">{state.kind === "error" ? t("Failed to load image.") : t("Loading...")}</p>}
  </figure>;
}

/** 渲染发布回执；发布不代表学习者已查看过页面。 */
export function MasterySourcePresentation({ events, placed }: {
  events: StreamEvent[];
  /** 已在其工具调用发生处渲染过的预览 URL。 */
  placed?: ReadonlySet<string>;
}) {
  return <>{presentedPages(events, placed ?? NONE).map(page => <SourcePage key={page.preview_url} page={page} />)}</>;
}

const NONE: ReadonlySet<string> = new Set();

/** 一次工具调用展示的页面，显示在该调用发生的位置。 */
export function MasterySourcePages({ pages }: { pages: PresentedPage[] }) {
  return <>{pages.map(page => <SourcePage key={page.preview_url} page={page} />)}</>;
}
