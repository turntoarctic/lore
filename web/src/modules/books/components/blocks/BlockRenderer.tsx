import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  ArrowUp,
  ArrowDown,
  Replace,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Block, BlockType, QuizAttempt } from "@/utils/book-types";
import MarkdownRenderer from "@/widgets/common/MarkdownRenderer";
import Tooltip from "@/core/ui/Tooltip";

import BlockBodyEditor from "./BlockBodyEditor";
import TextBlock from "./TextBlock";
import CalloutBlock from "./CalloutBlock";
import QuizBlock, { type QuizAttemptArgs } from "./QuizBlock";
import UserNoteBlock from "./UserNoteBlock";
import FigureBlock from "./FigureBlock";
import InteractiveBlock from "./InteractiveBlock";
import AnimationBlock from "./AnimationBlock";
import CodeBlock from "./CodeBlock";
import TimelineBlock from "./TimelineBlock";
import FlashCardsBlock from "./FlashCardsBlock";
import DeepDiveBlock from "./DeepDiveBlock";
import ConceptGraphBlock from "./ConceptGraphBlock";
import SectionBlock from "./SectionBlock";
import PlaceholderBlock from "./PlaceholderBlock";

// 破坏性控件在被"忘记"之前保持待确认状态的时长。
const CONFIRM_WINDOW_MS = 3500;

// 只是一段连续散文的块，因此纯文本框可以编辑它们而不破坏渲染器依赖的
// 结构。与后端的 `_EDITABLE_BLOCK_TYPES` 保持一致。
const EDITABLE_BODY_TYPES: BlockType[] = ["text", "callout"];

/** 块把正文存放在哪个键——`text` 块历史上同时使用两个键。 */
function bodyKeyFor(block: Block): "body" | "content" {
  return block.type === "text" && "content" in (block.payload || {})
    ? "content"
    : "body";
}

const CHANGEABLE_TYPES: BlockType[] = [
  "text",
  "section",
  "callout",
  "quiz",
  "code",
  "timeline",
  "flash_cards",
  "figure",
  "interactive",
  "animation",
  "deep_dive",
];

export interface BlockRendererProps {
  block: Block;
  onRegenerate?: (block: Block) => void;
  onDelete?: (block: Block) => void;
  onMove?: (block: Block, direction: "up" | "down") => void;
  onChangeType?: (block: Block, newType: BlockType) => void;
  onDeepDive?: (topic: string, blockId: string) => Promise<void> | void;
  onOpenPage?: (pageId: string) => void;
  onQuizAttempt?: (block: Block, args: QuizAttemptArgs) => void;
  onRequestSupplement?: (block: Block) => void;
  supplementing?: boolean;
  /** 之前的测验答案，透传给 `QuizBlock`。 */
  attempts?: QuizAttempt[];
  /** 保存编辑后的正文。省略则以只读方式渲染块。 */
  onUpdateBody?: (block: Block, body: string) => Promise<void> | void;
  pendingDeepDiveTopic?: string | null;
  bookId?: string;
  currentPageId?: string;
  bookLanguage?: string;
}

export default function BlockRenderer({
  block,
  onRegenerate,
  onDelete,
  onMove,
  onChangeType,
  onDeepDive,
  onOpenPage,
  onQuizAttempt,
  onRequestSupplement,
  supplementing = false,
  attempts,
  onUpdateBody,
  pendingDeepDiveTopic,
  bookId,
  currentPageId,
  bookLanguage,
}: BlockRendererProps) {
  const { t } = useTranslation();
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [editingBody, setEditingBody] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 删除控件位于一个只在指针悬停于块上时才存在的工具栏中。
  // 自动解除待确认状态，使一个已武装的状态绝不会比创建它的交互活得更久，
  // 从而在不经意间影响下一次点击。
  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(false), CONFIRM_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [confirmDelete]);

  if (block.status === "pending" || block.status === "generating") {
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-[rgb(var(--dt-ink,55_53_47)/0.028)] px-4 py-3 text-sm text-[var(--muted-foreground)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>{t("Generating {{type}}…", { type: t(block.type) })}</span>
      </div>
    );
  }
  if (block.status === "error") {
    const failure = block.metadata?.failure as
      | { kind?: string; message?: string; retryable?: boolean }
      | undefined;
    return (
      <div className="rounded-2xl border border-rose-300/60 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-100">
        <div className="mb-1 flex items-center gap-2 font-medium">
          <AlertTriangle className="h-4 w-4" />
          {t("{{type}} block failed", { type: t(block.type) })}
        </div>
        {failure?.kind && (
          <div className="mb-1 text-[11px] uppercase tracking-wider opacity-70">
            {failure.kind}
            {failure.retryable === false ? ` · ${t("not retryable")}` : ""}
          </div>
        )}
        <div className="text-xs opacity-80">
          {block.error || failure?.message || t("Unknown error")}
        </div>
        {onRegenerate && (
          <button
            onClick={() => onRegenerate(block)}
            className="mt-2 inline-flex rounded-md border border-rose-400/60 bg-white/40 px-2 py-1 text-xs font-medium hover:bg-white/60 dark:bg-white/10"
          >
            {t("Retry")}
          </button>
        )}
      </div>
    );
  }

  let body: React.ReactNode;
  switch (block.type) {
    case "text":
      body = <TextBlock block={block} />;
      break;
    case "section":
      body = <SectionBlock block={block} />;
      break;
    case "callout":
      body = <CalloutBlock block={block} />;
      break;
    case "quiz":
      body = (
        <QuizBlock
          block={block}
          onAttempt={onQuizAttempt}
          attempts={attempts}
          onRequestSupplement={
            onRequestSupplement ? () => onRequestSupplement(block) : undefined
          }
          supplementing={supplementing}
        />
      );
      break;
    case "user_note":
      body = (
        <UserNoteBlock
          block={block}
          onSave={
            onUpdateBody ? (value) => onUpdateBody(block, value) : undefined
          }
          // 读者刚插入的笔记按定义为空——直接让他们进入编辑，
          // 而不是让他们去找铅笔图标。
          autoEdit={!String(block.payload?.body || "").trim()}
        />
      );
      break;
    case "figure":
      body = <FigureBlock block={block} />;
      break;
    case "interactive":
      body = <InteractiveBlock block={block} />;
      break;
    case "animation":
      body = <AnimationBlock block={block} />;
      break;
    case "code":
      body = <CodeBlock block={block} />;
      break;
    case "timeline":
      body = <TimelineBlock block={block} />;
      break;
    case "flash_cards":
      body = <FlashCardsBlock block={block} />;
      break;
    case "deep_dive":
      body = (
        <DeepDiveBlock
          block={block}
          onDeepDive={onDeepDive}
          onOpenPage={onOpenPage}
          pendingTopic={pendingDeepDiveTopic}
        />
      );
      break;
    case "concept_graph":
      body = (
        <ConceptGraphBlock
          block={block}
          bookId={bookId}
          currentPageId={currentPageId}
          language={bookLanguage}
        />
      );
      break;
    default:
      body = <PlaceholderBlock block={block} />;
  }

  const canEditBody =
    !!onUpdateBody && EDITABLE_BODY_TYPES.includes(block.type);
  const currentBody = String(
    (block.payload as Record<string, unknown> | undefined)?.[
      bodyKeyFor(block)
    ] ?? "",
  );

  if (editingBody && onUpdateBody) {
    body = (
      <BlockBodyEditor
        initialValue={currentBody}
        onSave={async (value) => {
          await onUpdateBody(block, value);
          setEditingBody(false);
        }}
        onCancel={() => setEditingBody(false)}
      />
    );
  }

  const hasActions =
    !!onRegenerate || !!onDelete || !!onMove || !!onChangeType || canEditBody;

  const bridgeText = String(
    (block.payload as Record<string, unknown> | undefined)?.bridge_text ?? "",
  ).trim();
  const showBridge = bridgeText.length > 0;

  return (
    <div className="group relative" data-block-id={block.id}>
      {showBridge && (
        <div className="mb-3 text-[var(--foreground)]">
          <MarkdownRenderer content={bridgeText} variant="prose" />
        </div>
      )}
      {hasActions && (
        <div className="pointer-events-none absolute -top-3 right-2 z-10 flex translate-y-1 items-center gap-1 rounded-lg bg-[var(--card)] px-1 py-0.5 text-[var(--muted-foreground)] opacity-0 shadow-[var(--dt-shadow-sm,0_1px_3px_rgba(0,0,0,.12))] transition group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100">
          {onMove && (
            <>
              <Tooltip label={t("Move up")}>
                <button
                  onClick={() => onMove(block, "up")}
                  aria-label={t("Move up")}
                  className="pointer-events-auto rounded p-1 hover:bg-[var(--background)] hover:text-[var(--foreground)]"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
              <Tooltip label={t("Move down")}>
                <button
                  onClick={() => onMove(block, "down")}
                  aria-label={t("Move down")}
                  className="pointer-events-auto rounded p-1 hover:bg-[var(--background)] hover:text-[var(--foreground)]"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            </>
          )}
          {onChangeType && (
            <div className="relative pointer-events-auto">
              <Tooltip label={t("Change type")} suppressed={showTypeMenu}>
                <button
                  onClick={() => setShowTypeMenu((v) => !v)}
                  aria-label={t("Change type")}
                  aria-expanded={showTypeMenu}
                  className="rounded p-1 hover:bg-[var(--background)] hover:text-[var(--foreground)]"
                >
                  <Replace className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
              {showTypeMenu && (
                <div className="absolute right-0 top-full mt-1 max-h-60 w-44 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
                  {CHANGEABLE_TYPES.filter((type) => type !== block.type).map(
                    (type) => (
                      <button
                        key={type}
                        onClick={() => {
                          setShowTypeMenu(false);
                          onChangeType(block, type);
                        }}
                        className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-[var(--background)] hover:text-[var(--foreground)]"
                      >
                        {t(type)}
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          )}
          {canEditBody && !editingBody && (
            <Tooltip label={t("Edit text")}>
              <button
                onClick={() => setEditingBody(true)}
                aria-label={t("Edit text")}
                className="pointer-events-auto rounded p-1 hover:bg-[var(--background)] hover:text-[var(--foreground)]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
          {onRegenerate && (
            <Tooltip label={t("Regenerate")}>
              <button
                onClick={() => onRegenerate(block)}
                aria-label={t("Regenerate")}
                className="pointer-events-auto rounded p-1 hover:bg-[var(--background)] hover:text-[var(--foreground)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
          {onDelete && (
            <Tooltip
              label={
                confirmDelete
                  ? t("Click again to delete this block")
                  : t("Delete")
              }
            >
              <button
                onClick={() => {
                  if (confirmDelete) {
                    setConfirmDelete(false);
                    onDelete(block);
                  } else {
                    setConfirmDelete(true);
                  }
                }}
                onBlur={() => setConfirmDelete(false)}
                aria-label={
                  confirmDelete
                    ? t("Click again to delete this block")
                    : t("Delete")
                }
                className={`pointer-events-auto rounded p-1 ${
                  confirmDelete
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                    : "hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-500/10 dark:hover:text-rose-200"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      )}
      {body}
    </div>
  );
}
