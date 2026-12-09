/** 助手消息正文渲染:react-markdown + gfm + math(KaTeX);代码块走
 *  react-syntax-highlighter(oneDark)。不引 rehype-raw:LLM 输出里的
 *  原始 HTML 一律按纯文本处理,不做注入。 */
import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { PrismAsync as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

function MessageMarkdown({ content }: { content: string }) {
  return (
    <div className="ly-md text-[16px] leading-[1.75]">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          pre({ children }) {
            // 代码块外壳由 code 组件(SyntaxHighlighter)承担,剥掉默认 pre
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const match = /language-([\w+-]+)/.exec(className ?? "");
            const text = String(children).replace(/\n$/, "");
            if (!match && !text.includes("\n")) {
              // 行内代码
              return (
                <code
                  className="rounded bg-muted px-[0.35em] py-[0.15em] text-[0.875em]"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return (
              <SyntaxHighlighter
                language={match?.[1] ?? "text"}
                style={oneDark}
                customStyle={{
                  margin: "0.75em 0",
                  padding: "0.9em 1em",
                  borderRadius: "12px",
                  fontSize: "13.5px",
                  lineHeight: 1.6,
                }}
                codeTagProps={{ style: { fontFamily: "var(--font-mono, ui-monospace, monospace)" } }}
              >
                {text}
              </SyntaxHighlighter>
            );
          },
          a({ children, ...props }) {
            return (
              <a
                {...props}
                target="_blank"
                className="text-primary underline-offset-2 hover:underline"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MessageMarkdown);
