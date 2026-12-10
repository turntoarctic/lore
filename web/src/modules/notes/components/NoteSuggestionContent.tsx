import lazyComponent from "@/router/lazy-component"
import type { NoteBlock } from '@/utils/notes-api'
import { blockPreview } from '../model/blocks'
const Learning = lazyComponent(() => import('./NoteLearningContent'), { ssr: false })
const Markdown = lazyComponent(() => import('@/widgets/common/MarkdownRenderer'), { ssr: false })

export default function NoteSuggestionContent({
  blocks,
  markdown,
}: {
  blocks?: NoteBlock[] | null
  markdown: string
}) {
  if (!blocks?.length) return <Markdown content={markdown} />
  return (
    <>
      {blocks.map(block =>
        block.type === 'learning' ? (
          <Learning
            key={block.id}
            id={`review-${block.id}`}
            kind={String(block.props.kind || '')}
            prompt=""
            markdown={String(block.props.markdown || '')}
            data={String(block.props.data || '{}')}
            sourceUrl={String(block.props.sourceUrl || '')}
            readOnly
            onChange={() => {}}
          />
        ) : (
          <Markdown key={block.id} content={blockPreview(block)} />
        )
      )}
    </>
  )
}
