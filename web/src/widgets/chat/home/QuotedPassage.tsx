import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import Tooltip from "@/core/ui/Tooltip";

/** 每段引用共有的"竖线+文字"样式，无论是否已发送。 */
export const QUOTE_RULE_CLASS =
  "border-l-2 border-[color-mix(in_srgb,var(--primary)_45%,transparent)] pl-2.5 text-[12.5px] leading-relaxed text-[var(--muted-foreground)]";

/**
 * 下一条消息将要引用的段落，位于它将被发送的输入框之内。
 *
 * 按已发送气泡的画法绘制（一条竖线和文字，没有卡片），
 * 使引用在发送前后看起来一致。
 */
export function QuotedPassage({
  quote,
  onRemove,
}: {
  quote: string;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-1.5 px-4 pt-3">
      <p
        className={`line-clamp-2 min-w-0 flex-1 whitespace-pre-line ${QUOTE_RULE_CLASS}`}
      >
        {quote}
      </p>
      <Tooltip label={t("Remove quoted passage")}>
        <button
          type="button"
          aria-label={t("Remove quoted passage")}
          onClick={onRemove}
          className="-mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] transition hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
        >
          <X size={12} />
        </button>
      </Tooltip>
    </div>
  );
}
