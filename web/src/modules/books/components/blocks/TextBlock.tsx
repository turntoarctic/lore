import MarkdownRenderer from "@/widgets/common/MarkdownRenderer";
import type { Block } from "@/utils/book-types";

export interface TextBlockProps {
  block: Block;
}

export default function TextBlock({ block }: TextBlockProps) {
  // 生成的文本块把正文存放在 `body`；确定性构建的概览块使用 `content`。
  // 两者都接受——只读一个意味着概览引言和章节索引渲染成了空的 div。
  const body = String(block.payload?.body ?? block.payload?.content ?? "");

  return (
    <div className="text-[var(--foreground)]">
      <MarkdownRenderer content={body} variant="prose" />
    </div>
  );
}
