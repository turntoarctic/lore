/** 助手消息正文渲染:react-markdown + gfm + math(KaTeX);代码块走
 *  react-syntax-highlighter(oneDark)并带语言标签 + 复制钮工具条;
 *  mermaid 代码块交给 MermaidDiagram 懒加载渲染。不引 rehype-raw:
 *  LLM 输出里的原始 HTML 一律按纯文本处理,不做注入。 */
import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { PrismAsync as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import MermaidDiagram from "./MermaidDiagram";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

/** 代码块工具条:语言标签 + 复制钮(成功后图标变勾) */
function CodeToolbar({ language, text }: { language: string; text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between rounded-t-[12px] bg-[#2d2d3a] px-3 py-1.5">
      <span className="text-[11px] font-medium tracking-wide text-white/45">{language}</span>
      <button
        type="button"
        aria-label={t("chat.copy")}
        title={t("chat.copy")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          } catch {
            // 剪贴板不可用时静默
          }
        }}
        className="flex items-center gap-1 text-[11px] text-white/45 transition-colors hover:text-white/85"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {copied ? t("chat.code_copied") : t("chat.code_copy")}
      </button>
    </div>
  );
}

function MessageMarkdown({ content, streaming = false }: { content: string; streaming?: boolean }) {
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
            if (!match && !text.includes("\n") && !streaming) {
              // 行内代码;流式期间单行 fence 可能只是还没写完的块,按块渲染
              return (
                <code
                  className="rounded bg-muted px-[0.35em] py-[0.15em] text-[0.875em]"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            if (match?.[1] === "mermaid") {
              return <MermaidDiagram chart={text} />;
            }
            const language = match?.[1] ?? "text";
            return (
              <div className="my-[0.75em] overflow-hidden rounded-[12px]">
                <CodeToolbar language={language} text={text} />
                <SyntaxHighlighter
                  language={language}
                  style={oneDark}
                  customStyle={{
                    margin: 0,
                    padding: "0.9em 1em",
                    borderRadius: 0,
                    fontSize: "13.5px",
                    lineHeight: 1.6,
                  }}
                  codeTagProps={{ style: { fontFamily: "var(--font-mono, ui-monospace, monospace)" } }}
                >
                  {text}
                </SyntaxHighlighter>
              </div>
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
