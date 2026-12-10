import { useLayoutEffect, useRef } from "react";
import { X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import Tooltip from "@/core/ui/Tooltip";

export interface LeadToken {
  key: string;
  icon: LucideIcon;
  label: string;
  /** 它是什么类型的东西，用于移除提示："Skills"、"MCP"。 */
  kind: string;
  /** 显示在标签之前、使用不同的字体处理——目前只有创建
   *  模式的 "Create Skill" / "Create Persona" 标签使用。 */
  prefix?: string;
  onRemove: () => void;
}

/** 超过这个数量后，其余的折叠为一个 "+N"。 */
const SHOWN = 3;

/**
 * 本条消息所用的内容，写在消息开头。
 *
 * 在托盘中挑选的技能与连接器不是附件，因此不放在附件行：
 * 它们读起来像消息的开场词，如同一条命令，正文从它们之后开始。
 * 这条横带悬浮在首行之上并上报自身宽度；输入框据此缩进首行，
 * 使换行与光标的行为如同这些令牌真的存在于文本中。
 * 悬停令牌会把它的图标变成移除标记。
 */
export function ComposerLead({
  tokens,
  armed,
  hidden,
  onWidth,
}: {
  tokens: LeadToken[];
  /** 在文本开头按退格键标记了最后一个待移除的令牌。 */
  armed: boolean;
  /** 文本已滚动到首行之下；避开它的位置。 */
  hidden: boolean;
  onWidth: (width: number) => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    // offsetWidth 忽略入场变换，因此缩进只落一次。
    const report = () => onWidth(node.offsetWidth);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => {
      observer.disconnect();
      onWidth(0);
    };
  }, [onWidth]);
  const shown = tokens.length > SHOWN ? tokens.slice(0, SHOWN - 1) : tokens;
  const rest = tokens.slice(shown.length);
  return (
    <div
      ref={ref}
      role="group"
      aria-label={t("composer.lead.label")}
      className="dt-composer-lead"
      data-hidden={hidden || undefined}
    >
      {shown.map((token, index) => (
        <Tooltip key={token.key} label={`${t("Remove")} ${token.label}`} description={token.kind} side="top">
          <button
            type="button"
            onClick={token.onRemove}
            aria-label={`${t("Remove")} ${token.kind} · ${token.label}`}
            data-armed={(armed && !rest.length && index === shown.length - 1) || undefined}
            className="dt-lead-token"
          >
            <span aria-hidden className="dt-lead-icon">
              <token.icon size={15} strokeWidth={1.8} />
              <X size={14} strokeWidth={2.2} />
            </span>
            {token.prefix ? (
              <span className="dt-lead-prefix">{token.prefix}</span>
            ) : null}
            <span className="dt-lead-label">{token.label}</span>
          </button>
        </Tooltip>
      ))}
      {rest.length > 0 && (
        <Tooltip label={rest.map((token) => token.label).join(" · ")} side="top">
          <span tabIndex={0} className="dt-lead-more" data-armed={armed || undefined}>
            +{rest.length}
          </span>
        </Tooltip>
      )}
    </div>
  );
}
