import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  currentWorkspaceDraftLocation,
  saveWorkspaceDraft,
  readWorkspaceDraft,
  type WorkspaceDraft,
  type WorkspaceDraftLocation,
} from "@/utils/workspace-drafts";
import {
  ArrowUp,
  BookMarked,
  BookOpen,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Database,
  Loader2,
  MessageSquare,
  Mic,
  Paperclip,
  PencilRuler,
  Plug,
  Sparkles,
  Square,
  UserRound,
  Wand2,
  X,
} from "lucide-react";
import {
  ATTACHMENT_ACCEPT,
} from "@/utils/doc-attachments";
import { useTranslation } from "react-i18next";

import type { SelectedHistorySession } from "@/widgets/chat/HistorySessionPicker";
import type { SelectedQuestionEntry } from "@/widgets/chat/QuestionBankPicker";
import type { SelectedRecord } from "@/utils/notebook-selection-types";
import type { LLMSelection } from "@/modules/chat/model/protocol";
import { sameLLMSelection, type LLMOption } from "@/utils/llm-options";
import { effectiveReasoningEffort } from "@/utils/reasoning-effort";
import ChatSpaceMenu from "@/widgets/chat/space/LazyChatSpaceMenu";
import type { SpaceMemoryFile } from "@/utils/space-items";
import type { SelectedBookReference } from "@/utils/book-references";
import type { SelectedReadingReference } from "@/utils/reading-references";
import { usePartnerRoster } from "@/hooks/usePartnerRoster";
import { usePartnerGroups } from "@/hooks/usePartnerGroups";
import ContextBudgetChip, { type ContextBudget } from "./ContextBudgetChip";
import ComposerResources, {
  type ComposerResourceItem,
} from "./ComposerResources";
import KnowledgeSelector from "./KnowledgeSelector";
import ModelSelector from "./ModelSelector";
import styles from "./ChatComposer.module.css";
import { ComposerTray, type TrayCreate, type TrayMode } from "./ComposerTray";
import type { AnswerModeProps, PartnerLinkProps } from "./AnswerModeMenu";
import type { LeadToken } from "./ComposerLead";
import { modeIcon } from "./ComposerIcons";
import type { ComposerResourceCatalog } from "@/hooks/useComposerResources";
import type { ResourceSelection } from "@/modules/chat/ChatStateAdapter";
import { CREATE_KINDS, isCreationKind } from "@/utils/creations";

import TaskLinkSelector from "@/widgets/tasks/TaskLinkSelector";
import { useTaskBoard } from "@/utils/task-board-store";
import { sessionTaskLinks } from "@/utils/task-board-api";

type SpaceSelectionCounts = {
  attachments: number;
  knowledge: number;
  chatHistory: number;
  myAgents: number;
  books: number;
  reading: number;
  notebooks: number;
  questionBank: number;
  persona: number;
  memory: number;
};
import type { ContextTreeItem } from "./ContextReferenceTree";
import SelectedResources from "./SelectedResources";
import ComposerKnowledgeChip from "./ComposerKnowledgeChip";
import { knowledgeBaseRef } from "@/utils/knowledge-helpers";
import { ComposerInput, type ComposerInputHandle } from "./ComposerInput";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import type { CapabilityDef } from "@/modules/capabilities/presentation";
import AttachmentProcessingStatus from "./AttachmentProcessingStatus";
import { QuotedPassage } from "./QuotedPassage";
import { isQuoteAttachment, quoteText } from "@/utils/quote-attachments";
import {
  answerSnippet,
  isAnswerAttachment,
  readAnswerAttachment,
} from "@/modules/chat/inline-answers/answer-attachment";
import {
  answerAnchorId,
  questionAnchorId,
  scrollToAnchor,
} from "@/modules/chat/inline-answers/context";
import type { AttachmentProcessingItem } from "@/modules/chat/selectors/attachment-processing";
import Tooltip from "@/core/ui/Tooltip";
import { useCapabilityLabel } from "@/modules/ui-layout/tokens";
import { usePageCustomization } from "@/providers/PageCustomizationContext";
import { useUiLayout } from "@/hooks/useUiLayout";

interface PendingAttachment {
  type: string;
  filename: string;
  base64?: string;
  previewUrl?: string;
  size?: number;
  mimeType?: string;
  text?: string;
}

interface KnowledgeBase {
  name: string;
}

/** 能力选择器中的一行——内建列表与
 *  "More" 弹出层共用，保证两者渲染一致。 */
function CapMenuItem({
  cap,
  selected,
  onSelect,
}: {
  cap: CapabilityDef;
  selected: boolean;
  onSelect: (value: string) => void;
}) {
  const { t } = useTranslation();
  const capabilityLabel = useCapabilityLabel();

  const Icon = cap.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(cap.value)}
      className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors active:bg-[var(--muted)]/70 ${
        selected ? "bg-[var(--primary)]/[0.06]" : "hover:bg-[var(--muted)]/45"
      }`}
    >
      <Icon
        size={15}
        strokeWidth={1.7}
        className={`shrink-0 ${selected ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]"}`}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium leading-snug text-[var(--foreground)]">
          {capabilityLabel(cap)}
        </div>
        <div className="truncate text-[11px] leading-snug text-[var(--muted-foreground)]">
          {t(cap.description)}
        </div>
      </div>
      {selected && (
        <Check
          size={14}
          strokeWidth={2}
          className="shrink-0 text-[var(--primary)]"
        />
      )}
    </button>
  );
}

/**
 * 输入框的主操作是一个贯穿整轮对话的单一控件——发送、工作中、停止——
 * 而不是在点击瞬间互换位置的两个按钮。这是它的四种状态；只有外观变化。
 */
type SendState = "idle" | "blocked" | "ready" | "streaming";

/**
 * `idle` 状态在细线圆环上保留一个清晰可辨的图标，而不是把整个按钮调暗：
 * 半透明箭头叠在同样半透明的底色上，在任何主题里箭头都看不见。
 * 就绪状态由颜色表达（中性色 → 主色），而不是透明度。
 *
 * 半透明通过 `color-mix` 实现，而不是 Tailwind 的 `/NN` 透明度修饰符。
 * Tailwind 3 只能对该修饰符应用于可拆分为通道的颜色，
 * 因此 `bg-[var(--primary)]/90`——变量持有十六进制字面量时——
 * 编译后什么都不剩。这里用 `hover:ring-[5px]` 和上浮表达悬停状态；
 * 底色刻意不变，这也避免了朝一个在四种主题上都顺眼的方向混色。
 */
const SEND_STATE_CLASS: Record<SendState, string> = {
  idle: "cursor-default text-[var(--muted-foreground)] ring-1 ring-inset ring-[var(--border)]",
  // 图标用 `--foreground`，而非 `--primary-foreground`：这个底色是
  // `--muted-foreground` 的浅染，因此贴近背景色，
  // 四种主题下只有前景色保证能在其上辨识。
  // （曾继承 `--primary-foreground`，它在浅灰上是白色——看不见——
  // 但从未露出过，因为旧的 `/30` 编译后什么都不剩。）
  blocked:
    "bg-[color-mix(in_srgb,var(--muted-foreground)_30%,transparent)] text-[var(--foreground)] hover:bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]",
  ready:
    "bg-[var(--primary)] text-[var(--primary-foreground)] ring-[3px] ring-[color-mix(in_srgb,var(--primary)_18%,transparent)] hover:-translate-y-px hover:ring-[5px]",
  streaming: "bg-[var(--primary)] text-[var(--primary-foreground)]",
};

export default memo(function ChatComposer({
  taskSessionId,
  draftTaskIds = [],
  onDraftTaskIdsChange,
  onTasksLinked,
  composerRef,
  capMenuRef,
  capBtnRef,
  spaceMenuRef,
  spaceBtnRef,
  dragCounter,
  dragging,
  capMenuOpen,
  workspaceId = "",
  spaceMenuOpen,
  hasMessages,
  attachments,
  attachmentError,
  attachmentProcessing = [],
  activeCap,
  knowledgeBases,
  connectedAgents = [],
  selectedPartner = null,
  onSelectPartner,
  selectedPartnerGroup = null,
  onSelectPartnerGroup,
  answerBy = null,
  onAnswerByChange,
  selectedAgent = null,
  onSelectAgent,
  subagentBudget = null,
  onSubagentBudgetChange,
  llmOptions,
  activeLLMDefault,
  llmSelection,
  llmOptionsLoading,
  llmOptionsError,
  onRefreshLLMOptions,
  contextBudget = null,
  selectedNotebookRecords,
  selectedBookReferences,
  selectedReadingReferences = [],
  selectedHistorySessions,
  selectedAgentSessions,
  selectedQuestionEntries,
  notebookReferenceGroups,
  selectedPersona,
  selectedMemoryFiles,
  selectedKnowledgeBases,
  isStreaming,
  awaitingUserReply = false,
  isVisualizeMode,
  capabilityNeedsConfig,
  capabilityConfigConfirmed,
  onRequestConfigConfirm,
  capabilities: allCapabilities,
  customizable = false,
  onSetCapMenuOpen,
  onSetSpaceMenuOpen,
  onToggleKB,
  onSelectLLM,
  onSelectNotebookPicker,
  onSelectBookPicker,
  onSelectReadingPicker,
  onSelectHistoryPicker,
  onSelectAgentsPicker,
  onSelectQuestionBankPicker,
  onSelectPersonaPicker,
  onSelectMemoryPicker,
  onClearPersona,
  personaSelection,
  onPersonaSelectionChange,
  personaSelectorOpen,
  onPersonaSelectorOpenChange,
  replyLanguageOverride,
  replyLanguageOptions,
  replyLanguageDefaultLabel,
  replyLanguageDisabled,
  onReplyLanguageChange,
  resourceCatalog,
  resourceSelection,
  onResourceSelectionChange,
  createTarget = null,
  onCreateTargetChange,
  agentsAvailable = true,
  onToggleMemoryFile,
  onSend,
  onRemoveAttachment,
  onPreviewAttachment,
  onRemoveHistory,
  onRemoveAgent,
  onRemoveBookReference,
  onRemoveReadingReference,
  onRemoveNotebook,
  onRemoveQuestion,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onPaste,
  onAddFiles,
  onSelectCapability,
  onCancelStreaming,
  prefillInputRef,
  focusInputRef,
  queueWhileStreaming = false,
  inputFooter,
  inputPlaceholder,
  inputPlaceholderCompletion,
  inputHeader,
  showCapabilityChip = true,
  docked = false,
  trayEnd,
  modelSelectorInTray = false,
}: {
  taskSessionId?: string | null;
  draftTaskIds?: string[];
  onDraftTaskIdsChange?: (ids: string[]) => void;
  onTasksLinked?: () => void;
  composerRef: RefObject<HTMLDivElement | null>;
  capMenuRef: RefObject<HTMLDivElement | null>;
  capBtnRef: RefObject<HTMLButtonElement | null>;
  spaceMenuRef: RefObject<HTMLDivElement | null>;
  spaceBtnRef: RefObject<HTMLButtonElement | null>;
  dragCounter: RefObject<number>;
  dragging: boolean;
  capMenuOpen: boolean;
  /* 对话所用的工作区，用于任务关联。选择工作区是
     外壳的职责（侧边栏和位置标签），不是输入框的。 */
  workspaceId?: string;
  spaceMenuOpen: boolean;
  hasMessages: boolean;
  attachments: PendingAttachment[];
  attachmentError: string | null;
  attachmentProcessing?: AttachmentProcessingItem[];
  activeCap: CapabilityDef;
  knowledgeBases: KnowledgeBase[];
  /** 本轮可选的已连接本地子智能体（Claude Code / Codex）。 */
  connectedAgents?: { name: string; kind?: string }[];
  /** 本轮选中的已连接智能体（单选，如有）。 */
  selectedPartner?: string | null;
  onSelectPartner?: (id: string | null) => void;
  selectedPartnerGroup?: string | null;
  onSelectPartnerGroup?: (id: string | null) => void;
  /** 代 Lore 回答者：`partner:<id>`、`subagent:<name>` 或 null。 */
  answerBy?: string | null;
  onAnswerByChange?: (value: string | null) => void;
  selectedAgent?: string | null;
  onSelectAgent?: (name: string | null) => void;
  /** 本轮 Lore 可询问所选智能体的最大次数。 */
  subagentBudget?: number | null;
  onSubagentBudgetChange?: (budget: number) => void;
  llmOptions: LLMOption[];
  activeLLMDefault: LLMSelection | null;
  llmSelection: LLMSelection | null;
  llmOptionsLoading: boolean;
  llmOptionsError: boolean;
  onRefreshLLMOptions?: () => void;
  /**
   * 上一报告轮次测得的上下文窗口占用明细。
   * 不追踪它的界面（测验追问）会省略该属性，且在第一轮完成前为 null——
   * 这两种情况下都会完全跳过该标签。
   */
  contextBudget?: ContextBudget | null;
  selectedNotebookRecords: SelectedRecord[];
  selectedBookReferences: SelectedBookReference[];
  selectedReadingReferences?: SelectedReadingReference[];
  selectedHistorySessions: SelectedHistorySession[];
  selectedAgentSessions: SelectedHistorySession[];
  selectedQuestionEntries: SelectedQuestionEntry[];
  notebookReferenceGroups: Array<{
    notebookId: string;
    notebookName: string;
    count: number;
  }>;
  selectedPersona: string | null;
  selectedMemoryFiles: SpaceMemoryFile[];
  selectedKnowledgeBases: string[];
  isStreaming: boolean;
  /** 当前轮次在 ask_user 卡片上暂停，等待用户回答。 */
  awaitingUserReply?: boolean;
  isVisualizeMode: boolean;
  /**
   * 当前激活的能力（如测验 / 可视化 / 研究）在发送前需要显式配置时为 true。
   * 为 true 时，`canSend` 以 `capabilityConfigConfirmed` 为门槛。
   */
  capabilityNeedsConfig: boolean;
  capabilityConfigConfirmed: boolean;
  /**
   * 当需要配置但尚未确认时用户点击发送按钮的回调。
   * 页面用它来展示配置卡片（打开活动面板并滚动到该卡片等）。
   */
  onRequestConfigConfirm: () => void;
  capabilities: CapabilityDef[];
  customizable?: boolean;
  onSetCapMenuOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  onSetSpaceMenuOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  onToggleKB: (name: string) => void;
  onSelectLLM: (selection: LLMSelection | null) => void;
  onSelectNotebookPicker: () => void;
  onSelectBookPicker: () => void;
  onSelectReadingPicker?: () => void;
  onSelectHistoryPicker: () => void;
  onSelectAgentsPicker: () => void;
  onSelectQuestionBankPicker: () => void;
  onSelectPersonaPicker: () => void;
  onSelectMemoryPicker: () => void;
  onClearPersona: () => void;
  /**
   * 会话-人设联动（仅主聊天）。提供 `onPersonaSelectionChange` 时，
   * 托盘的回答列表会提供回答风格，且输入框接受打开该列表的 `/persona`。
   * 测验追问界面省略这些，保留其逐轮人设选择器的流程。
   */
  personaSelection?: string;
  onPersonaSelectionChange?: (persona: string) => void;
  personaSelectorOpen?: boolean;
  onPersonaSelectorOpenChange?: (open: boolean) => void;
  /** 主聊天的会话级回复语言，通过 /language 选择。 */
  replyLanguageOverride?: string | null;
  replyLanguageOptions?: readonly { value: string; label: string }[];
  replyLanguageDefaultLabel?: string;
  replyLanguageDisabled?: boolean;
  onReplyLanguageChange?: (value: string) => void;
  /**
   * 本对话的技能 / MCP 收窄。三者一同提供：目录是可挑选的范围
   * （已按工作区允许的范围裁剪），选择是已挑选的内容，
   * 为空表示对话继承全部。没有侧栏的界面省略这三者并保持继承，
   * 与选择器出现之前完全一致。
   */
  resourceCatalog?: ComposerResourceCatalog;
  resourceSelection?: ResourceSelection;
  onResourceSelectionChange?: (selection: ResourceSelection) => void;
  /** 创建模式：本对话正在创作的作品类型，或为 null。
   *  仅当父组件同时提供两者时才渲染（并显示托盘入口）。 */
  createTarget?: string | null;
  onCreateTargetChange?: (value: string | null) => void;
  /** 隐藏"我的智能体"引用入口（如测验追问界面）。 */
  agentsAvailable?: boolean;
  onToggleMemoryFile: (file: SpaceMemoryFile) => void;
  onSend: (content: string) => void;
  onRemoveAttachment: (index: number) => void;
  onPreviewAttachment?: (index: number) => void;
  onRemoveHistory: (sessionId: string) => void;
  onRemoveAgent: (sessionId: string) => void;
  onRemoveBookReference: (bookId: string) => void;
  onRemoveReadingReference?: (materialId: string) => void;
  onRemoveNotebook: (notebookId: string) => void;
  onRemoveQuestion: (entryId: number) => void;
  onDragEnter: (event: React.DragEvent) => void;
  onDragLeave: (event: React.DragEvent) => void;
  onDragOver: (event: React.DragEvent) => void;
  onDrop: (event: React.DragEvent) => void;
  onPaste: (event: React.ClipboardEvent) => void;
  onAddFiles: (files: File[]) => void;
  onSelectCapability: (value: string) => void;
  onCancelStreaming: () => void;
  /**
   * 可选 ref，输入框挂载后会把它的 ``prefillInput`` 函数写入其中，
   * 让消息列表一侧（特别是 ``AskUserOptions`` 的标签）能向文本域
   * 放入字符串，而无需直接持有输入框的命令式句柄。
   */
  prefillInputRef?: React.MutableRefObject<((text: string) => void) | null>;
  /** 接收一个将光标移入文本域的函数。 */
  focusInputRef?: React.MutableRefObject<(() => void) | null>;
  /** 允许在轮次运行期间发送消息；界面会将其排队。 */
  queueWhileStreaming?: boolean;
  /** 显示在输入框正上方、附件之下（排队区）。 */
  inputFooter?: ReactNode;
  /** 覆盖输入框占位符（如测验追问）。 */
  inputPlaceholder?: string;
  /** 输入框为空时 Tab 键接受的内容。见 ComposerInput。 */
  inputPlaceholderCompletion?: string;
  /**
   * 界面自有、显示在框内文本上方的上下文——阅读伴侣的引用段落。
   * 放在框内而非上方，使其读起来像正在编写的消息的一部分，
   * 而不是悬浮其上的卡片。
   */
  inputHeader?: ReactNode;
  /**
   * 隐藏能力标签。只会运行一种能力、并在自身界面中写明其名称的
   * 界面，从一个什么也选不了的选择器中得不到任何好处。
   */
  showCapabilityChip?: boolean;
  /**
   * 输入框位于窄面板（侧聊）底部而非空页面中部：
   * 它从一开始就保持单行高度，且列表始终向上展开、留在面板内，
   * 永不越过其底边。
   */
  docked?: boolean;
  /** 界面自有的控件，位于托盘最远端（谁来回答）。 */
  trayEnd?: ReactNode;
  /** 将模型与推理力度选择器移入托盘栏。 */
  modelSelectorInTray?: boolean;
}) {
  const { t } = useTranslation();
  const capabilityLabel = useCapabilityLabel();
  const { value: pageCustomization } = usePageCustomization();
  const controls = customizable ? pageCustomization.chat.controls : undefined;
  const capabilities = customizable ? allCapabilities.filter(cap => !pageCustomization.chat.hidden_modes.includes(cap.value)) : allCapabilities;
  // 现代布局在托盘中选择模式并把它写在消息开头；
  // 经典布局则把它的标签保留在工具栏中。
  const modeInTray = useUiLayout() === "modern" && showCapabilityChip;
  const canSelectPartner = Boolean(onSelectPartner || onAnswerByChange);
  const canSelectGroup = Boolean(onSelectPartnerGroup);
  const {
    partners,
    loading: partnersLoading,
    error: partnerLoadError,
  } = usePartnerRoster(canSelectPartner);
  const partnerName = partners.find(partner => partner.partner_id === selectedPartner)?.name || selectedPartner;
  const {
    groups: partnerGroups,
    loading: groupsLoading,
    error: groupLoadError,
  } = usePartnerGroups(canSelectGroup);
  const partnerGroupName = partnerGroups.find(group => group.group_id === selectedPartnerGroup)?.name || selectedPartnerGroup;

  const CapIcon = activeCap.icon;

  const [hasContent, setHasContent] = useState(false);
  const [requestedResourceKey, setRequestedResourceKey] = useState<string | undefined>(undefined);
  const [moreCapsOpen, setMoreCapsOpen] = useState(false);
  const [lastCapMenuOpen, setLastCapMenuOpen] = useState(capMenuOpen);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const restoreFocusOnReturnRef = useRef(false);
  const inputHandleRef = useRef<ComposerInputHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const draftAttachmentsRef = useRef(attachments);
  const addDraftFilesRef = useRef(onAddFiles);
  useEffect(() => {
    draftAttachmentsRef.current = attachments;
  }, [attachments]);
  useEffect(() => {
    addDraftFilesRef.current = onAddFiles;
  }, [onAddFiles]);
  const restoredDraftRef = useRef(false);
  const restoreFailedRef = useRef(false);
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftDirtyRef = useRef(false);
  const draftRevisionRef = useRef(0);
  const draftLocationRef = useRef<WorkspaceDraftLocation | null>(null);
  const draftTextRef = useRef("");
  const interactedBeforeRestoreRef = useRef(false);
  const restoreBaseRef = useRef<WorkspaceDraft | undefined | null>(null);
  const suppressDraftSaveRef = useRef(false);

  const draftWritesRef = useRef<Promise<void>>(Promise.resolve());
  const enqueueDraftWrite = useCallback((write: () => Promise<void>) => {
    const pending = draftWritesRef.current.catch(() => {}).then(write);
    draftWritesRef.current = pending;
    return pending;
  }, []);

  const collectDraft = useCallback(
    (): WorkspaceDraft => ({
      // 把最后的值保存在 ref 里：卸载清理运行时命令式句柄可能已分离。
      text: draftTextRef.current,
      attachments: draftAttachmentsRef.current.map(
        ({ filename, base64, mimeType }) => ({ filename, base64, mimeType }),
      ),
    }),
    [],
  );

  const cancelDraftSave = useCallback(() => {
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    draftDirtyRef.current = false;
  }, []);

  const saveDraftInBackground = useCallback(async () => {
    if (!draftDirtyRef.current) return;
    const location = draftLocationRef.current;
    if (!location) return;
    const draft = collectDraft();
    draftDirtyRef.current = false;
    try {
      await enqueueDraftWrite(async () => {
      if (restoreFailedRef.current) {
        // 存储的草稿从未进入输入框；改为合并，
        // 而不是只用失败之后输入的内容覆盖它。
        if (restoreBaseRef.current === null) {
          restoreBaseRef.current = await readWorkspaceDraft(
            location.workspaceId,
            location.pathname,
          );
        }
        const base = restoreBaseRef.current;
        await saveWorkspaceDraft(
          {
            text: [base?.text, draft.text].filter(Boolean).join("\n"),
            attachments: [...(base?.attachments ?? []), ...draft.attachments],
          },
          location.workspaceId,
          location.pathname,
        );
      } else {
        await saveWorkspaceDraft(draft, location.workspaceId, location.pathname);
      }
      });
    } catch (error) {
      draftDirtyRef.current = true;
      console.warn("[ChatComposer] workspace draft autosave failed", error);
    }
  }, [collectDraft, enqueueDraftWrite]);

  const scheduleDraftSave = useCallback(() => {
    if (!restoredDraftRef.current && !restoreFailedRef.current) return;
    draftDirtyRef.current = true;
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = setTimeout(() => {
      draftSaveTimerRef.current = null;
      void saveDraftInBackground();
    }, 500);
  }, [saveDraftInBackground]);
  useEffect(() => {
    let alive = true;
    const location = currentWorkspaceDraftLocation();
    draftLocationRef.current = location;
    const restore = readWorkspaceDraft(location.workspaceId, location.pathname);
    if (!restoredDraftRef.current) {
      void restore
        .then((draft) => {
          if (!alive || restoredDraftRef.current) return;
          restoredDraftRef.current = true;
          if (!draft) {
            if (interactedBeforeRestoreRef.current) scheduleDraftSave();
            return;
          }
          const current = inputHandleRef.current?.getValue() || "";
          const restoredText = current ? `${draft.text}\n${current}` : draft.text;
          draftTextRef.current = restoredText;
          // 恢复不属于用户输入；不要排队保存而把草稿原样写回存储。
          suppressDraftSaveRef.current = true;
          inputHandleRef.current?.setValue(restoredText);
          queueMicrotask(() => {
            suppressDraftSaveRef.current = false;
          });
          if (interactedBeforeRestoreRef.current) scheduleDraftSave();
          const files = draft.attachments
            .filter((item) => item.base64)
            .map((item) => {
              const bytes = Uint8Array.from(atob(item.base64!), (char) =>
                char.charCodeAt(0),
              );
              return new File([bytes], item.filename, {
                type: item.mimeType || "application/octet-stream",
              });
            });
          if (files.length) addDraftFilesRef.current(files);
        })
        .catch((error) => {
          if (!alive) return;
          restoreFailedRef.current = true;
          console.warn(
            "[ChatComposer] workspace draft restore failed; keeping the stored draft untouched",
            error,
          );
        });
    }
    // 存储的草稿从未进入输入框，因此原样保存输入框内容可能会覆盖它。
    // 没有输入新内容时跳过；否则把新输入合并到存储草稿之上。
    // 如果连重读都失败，则拒绝切换（与主界面一致），以免丢失新输入。
    const saveAfterFailedRestore = () => {
      restoreFailedRef.current = true;
      const draft = collectDraft();
      if (!draft.text && !draft.attachments.length) return Promise.resolve();
      const merge = (stored?: WorkspaceDraft) =>
        saveWorkspaceDraft({
          text: [stored?.text, draft.text].filter(Boolean).join("\n"),
          attachments: [...(stored?.attachments ?? []), ...draft.attachments],
        }, location.workspaceId, location.pathname);
      // Re-read only once per mount so a retried switch merges the original
      // stored draft instead of re-appending the composer to itself. Autosave
      // shares the same cache: it may already have written base + typed text.
      if (restoreBaseRef.current !== null) return merge(restoreBaseRef.current);
      return readWorkspaceDraft(location.workspaceId, location.pathname).then((stored) => {
        restoreBaseRef.current = stored ?? { text: "", attachments: [] };
        return merge(restoreBaseRef.current);
      });
    };
    const save = (event: Event) => {
      (event as CustomEvent<Promise<void>[]>).detail.push(
        enqueueDraftWrite(async () => {
          // 切换（以及导航前的草稿转移）必须等待较早的自动保存完成，
          // 包括其中异步的身份读取。
          await restore.catch(() => { restoreFailedRef.current = true; });
          const revision = draftRevisionRef.current;
          if (restoreFailedRef.current) {
            await saveAfterFailedRestore();
          } else {
            await saveWorkspaceDraft(collectDraft(), location.workspaceId, location.pathname);
          }
          // 成功的切换已持久化该版本。不要让卸载流程恢复一个
          // beforeNavigate 刚刚移走的源草稿。
          // 如果保存期间用户又输入了内容，保留较新的输入为脏状态。
          if (draftRevisionRef.current === revision) cancelDraftSave();
        }),
      );
    };
    window.addEventListener("lore:before-workspace-switch", save);
    return () => {
      alive = false;
      window.removeEventListener("lore:before-workspace-switch", save);
      if (draftSaveTimerRef.current) {
        clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
      if (!draftDirtyRef.current) return;
      if (restoredDraftRef.current || restoreFailedRef.current) {
        void saveDraftInBackground();
        return;
      }
      // 输入框在存储草稿到达前卸载。把它与已输入的内容合并，两边都不丢失。
      void enqueueDraftWrite(async () => {
        let draft: WorkspaceDraft | undefined;
        try {
          draft = await restore;
        } catch {
          if (draftDirtyRef.current) await saveAfterFailedRestore();
          return;
        }
        if (!draftDirtyRef.current) return;
        const current = collectDraft();
        await saveWorkspaceDraft({
          text: [draft?.text, current.text].filter(Boolean).join("\n"),
          attachments: [...(draft?.attachments ?? []), ...current.attachments],
        }, location.workspaceId, location.pathname);
      }).catch((error) => {
        console.warn("[ChatComposer] could not preserve draft after unmount", error);
      });
    };
  }, [cancelDraftSave, collectDraft, enqueueDraftWrite, saveDraftInBackground, scheduleDraftSave]);

  // 附件是同一份草稿的一部分。用签名作廉价手段响应增删，
  // 而不必在父组件每次渲染时都重新保存。
  const attachmentSignature = attachments
    .map((item) => `${item.filename}:${item.base64?.length ?? 0}:${item.mimeType ?? ""}`)
    .join("|");
  const attachmentsInitializedRef = useRef(false);
  useEffect(() => {
    if (!attachmentsInitializedRef.current) {
      attachmentsInitializedRef.current = true;
      return;
    }
    if (suppressDraftSaveRef.current) return;
    draftRevisionRef.current += 1;
    if (!restoredDraftRef.current && !restoreFailedRef.current) {
      interactedBeforeRestoreRef.current = true;
      draftDirtyRef.current = true;
      return;
    }
    draftLocationRef.current = currentWorkspaceDraftLocation();
    scheduleDraftSave();
  }, [attachmentSignature, scheduleDraftSave]);
  if (lastCapMenuOpen !== capMenuOpen) {
    setLastCapMenuOpen(capMenuOpen);
    if (!capMenuOpen) setMoreCapsOpen(false);
  }

  useEffect(() => {
    if (!prefillInputRef) return;
    prefillInputRef.current = (text: string) => {
      inputHandleRef.current?.setValue(text);
    };
    return () => {
      if (prefillInputRef) prefillInputRef.current = null;
    };
  }, [prefillInputRef]);

  // 麦克风 → 语音转文字。把转写内容追加到输入框已有内容之后，
  // 使口述短语能与键入文本组合。
  const handleTranscript = useCallback((text: string) => {
    const current = inputHandleRef.current?.getValue() || "";
    const next = current.trim() ? `${current.trimEnd()} ${text}` : text;
    inputHandleRef.current?.setValue(next);
  }, []);
  const recorder = useVoiceRecorder(handleTranscript);

  const handlePickFiles = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(event.target.files ?? []);
      if (picked.length) onAddFiles(picked);
      // 重置以便两次选择同一文件时仍能触发 `change`。
      event.target.value = "";
    },
    [onAddFiles],
  );

  const focusTextarea = useCallback(() => {
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!focusInputRef) return;
    focusInputRef.current = focusTextarea;
    return () => {
      focusInputRef.current = null;
    };
  }, [focusInputRef, focusTextarea]);

  useEffect(() => {
    const rememberFocus = () => {
      restoreFocusOnReturnRef.current =
        document.activeElement === textareaRef.current;
    };
    const restoreFocus = () => {
      if (
        restoreFocusOnReturnRef.current &&
        document.visibilityState === "visible"
      ) {
        focusTextarea();
      }
    };

    window.addEventListener("blur", rememberFocus);
    window.addEventListener("focus", restoreFocus);
    document.addEventListener("visibilitychange", restoreFocus);
    return () => {
      window.removeEventListener("blur", rememberFocus);
      window.removeEventListener("focus", restoreFocus);
      document.removeEventListener("visibilitychange", restoreFocus);
    };
  }, [focusTextarea]);

  useEffect(() => {
    if (!hasMessages) focusTextarea();
  }, [hasMessages, focusTextarea]);

  const handleSelectCapability = useCallback(
    (value: string) => {
      setMoreCapsOpen(false);
      onSelectCapability(value);
    },
    [onSelectCapability, setMoreCapsOpen],
  );

  // 推理力度选择器背后的模型：对话当前的选择，
  // 与 ModelSelector 渲染逻辑一致地回退到账户默认值。
  const effortModelOption = useMemo(
    () =>
      llmOptions.find((option) =>
        sameLLMSelection(option, llmSelection ?? activeLLMDefault),
      ) ?? null,
    [llmOptions, llmSelection, activeLLMDefault],
  );

  // 切换模型会丢弃推理力度覆盖：新模型可能不支持存储的档位，
  // 且 #641 的约定是只发送所选模型支持的值。
  const handleSelectLLM = useCallback(
    (selection: LLMSelection | null) => {
      onSelectLLM(
        selection
          ? { profile_id: selection.profile_id, model_id: selection.model_id }
          : null,
      );
    },
    [onSelectLLM],
  );

  const handleSelectReasoningEffort = useCallback(
    (effort: string | null) => {
      const base = llmSelection ?? activeLLMDefault;
      if (!base) return;
      onSelectLLM(
        effort
          ? {
              profile_id: base.profile_id,
              model_id: base.model_id,
              reasoning_effort: effort,
            }
          : { profile_id: base.profile_id, model_id: base.model_id },
      );
    },
    [llmSelection, activeLLMDefault, onSelectLLM],
  );

  const handleSelectModelReasoning = useCallback(
    (selection: LLMSelection, effort: string | null) => {
      onSelectLLM(
        effort
          ? {
              profile_id: selection.profile_id,
              model_id: selection.model_id,
              reasoning_effort: effort,
            }
          : {
              profile_id: selection.profile_id,
              model_id: selection.model_id,
            },
      );
    },
    [onSelectLLM],
  );

  // 所选模型不再支持的持久化覆盖（#641——例如目录把模型限制为
  // low/high 之后仍保存着 `xhigh`）会在模型选项加载后从对话选择中移除，
  // 复用选择器自身的 onChange 持久化路径。
  // 当选项尚未解析（加载中，或目录不再列出该配置）时什么都不清除，
  // 让合法值在启动时得以保留；发送路径则改为省略无法校验的覆盖。
  useEffect(() => {
    const override = llmSelection?.reasoning_effort;
    if (!override || !effortModelOption) return;
    if (effectiveReasoningEffort(effortModelOption, override)) return;
    handleSelectReasoningEffort(null);
  }, [llmSelection, effortModelOption, handleSelectReasoningEffort]);

  // 函数式更新形式让 `handleInputChange` 在每次按键时保持引用稳定
  // （deps 中没有 `hasContent`），因此记忆化的 ComposerInput
  // 不会仅因为我们观测到内容空/非空切换就被重新渲染。
  const handleInputChange = useCallback((val: string) => {
    draftTextRef.current = val;
    const next = !!val.trim();
    setHasContent((prev) => (prev === next ? prev : next));
    if (suppressDraftSaveRef.current) return;
    draftRevisionRef.current += 1;
    if (!restoredDraftRef.current && !restoreFailedRef.current) {
      interactedBeforeRestoreRef.current = true;
      draftDirtyRef.current = true;
      return;
    }
    draftLocationRef.current = currentWorkspaceDraftLocation();
    scheduleDraftSave();
  }, [scheduleDraftSave]);

  const doSend = useCallback(
    (content: string) => {
      // 键盘与按钮提交共用同一套准入检查。
      // 被拒绝的提交必须把草稿留在输入框中。
      if (isStreaming && !awaitingUserReply) return false;
      if (capabilityNeedsConfig && !capabilityConfigConfirmed) {
        onRequestConfigConfirm();
        return false;
      }
      onSend(content);
      if (restoredDraftRef.current && !restoreFailedRef.current) {
        const location = draftLocationRef.current ?? currentWorkspaceDraftLocation();
        void enqueueDraftWrite(() => saveWorkspaceDraft(
          { text: "", attachments: [] },
          location.workspaceId,
          location.pathname,
        )).catch(() => {});
      }
      setHasContent(false);
      // 抑制下面的清空操作本会排队的草稿保存：
      // 消息已发送，没有留下任何需要恢复的内容。
      suppressDraftSaveRef.current = true;
      inputHandleRef.current?.clear();
      draftTextRef.current = "";
      queueMicrotask(() => {
        suppressDraftSaveRef.current = false;
      });
      cancelDraftSave();
      // 发送可能把焦点移到按钮上，或把空状态输入框重渲染为会话布局。
      // 在这次更新之后恢复焦点，让用户可以继续输入，
      // 包括切回标签页之后。
      focusTextarea();
      return true;
    },
    [awaitingUserReply, capabilityConfigConfirmed, capabilityNeedsConfig,
      cancelDraftSave, enqueueDraftWrite, focusTextarea, isStreaming, onRequestConfigConfirm, onSend],
  );

  const { board: taskBoard } = useTaskBoard();
  const linkedTaskIds = taskSessionId
    ? sessionTaskLinks(taskBoard, taskSessionId, workspaceId ?? "")?.task_ids ?? []
    : draftTaskIds;
  const taskPanelPending = useRef(false);
  useEffect(() => {
    // 让用户先完成任务选择，再由查看器改变布局。
    if (taskPanelPending.current && !spaceMenuOpen && !personaSelectorOpen) {
      taskPanelPending.current = false;
      onTasksLinked?.();
    }
  }, [spaceMenuOpen, personaSelectorOpen, onTasksLinked]);

  const hasReferences =
    !!linkedTaskIds.length ||
    !!attachments.length ||
    !!selectedBookReferences.length ||
    !!selectedReadingReferences.length ||
    !!selectedNotebookRecords.length ||
    !!selectedHistorySessions.length ||
    !!selectedAgentSessions.length ||
    !!selectedQuestionEntries.length ||
    !!selectedPersona ||
    !!selectedMemoryFiles.length;

  // `capabilityNeedsConfig && !capabilityConfigConfirmed` 会阻止发送，
  // 迫使用户先在右侧活动面板中点击*确认*。
  // 在此状态下点击发送按钮会展示配置卡片
  // （通过 `onRequestConfigConfirm`），而不是静默地什么都不做。
  const isConfigBlocked = capabilityNeedsConfig && !capabilityConfigConfirmed;
  const hasIntent = hasContent || hasReferences;
  // 停在问题上的轮次技术上仍在流式运行，但唯一能推动它前进的是用户的回答。
  // 在那里锁定输入框会让交互卡片成为唯一的回答方式——
  // 一旦卡片渲染失败，学习者就完全没有了出路。
  // 在界面能为运行中的轮次暂存消息时，轮中输入的消息会被发送（排队），
  // 停止则变成独立的按钮。
  const queuing = Boolean(queueWhileStreaming) && isStreaming && !awaitingUserReply;
  const streamingBlocksSend = isStreaming && !awaitingUserReply && !(queuing && hasIntent);
  const canSend = hasIntent && !streamingBlocksSend && !isConfigBlocked;

  // `blocked` 只在有意图之后存在：没有它按钮会停在 `idle`，
  // 空输入框就不会呈现可发送的暗示。这使意图——而不是 `canSend`——
  // 成为决定交互性的因素，`blocked` 状态因此可以保持可点击并展示配置卡片。
  const sendState: SendState = streamingBlocksSend
    ? "streaming"
    : !hasIntent
      ? "idle"
      : isConfigBlocked
        ? "blocked"
        : "ready";

  const spaceSelectionCounts: SpaceSelectionCounts = {
    attachments: attachments.length,
    knowledge: selectedKnowledgeBases.length,
    chatHistory: selectedHistorySessions.length,
    myAgents: selectedAgentSessions.length,
    books: selectedBookReferences.reduce(
      (total, ref) => total + ref.pages.length,
      0,
    ),
    reading: selectedReadingReferences.reduce(
      (total, reference) => total + reference.units.length,
      0,
    ),
    notebooks: selectedNotebookRecords.length,
    questionBank: selectedQuestionEntries.length,
    persona: selectedPersona ? 1 : 0,
    memory: selectedMemoryFiles.length,
  };
  // 文件、引用与会话资源的统一选择摘要。
  const contextTreeItems: ContextTreeItem[] = [
    // 引用绘制为输入框上方的段落，而不是列为文件。
    ...attachments.flatMap((file, index): ContextTreeItem[] => isQuoteAttachment(file) || isAnswerAttachment(file) ? [] : [{key:`file-${index}`, icon:Paperclip, kind:t("Attach files"),label:file.filename,thumbnailUrl:file.type === "image" ? file.previewUrl : undefined,onClick:()=>onPreviewAttachment?.(index),onRemove:()=>onRemoveAttachment(index)}]),
    ...selectedKnowledgeBases.map((id): ContextTreeItem => ({key:`kb-${id}`,icon:Database,kind:t("Knowledge"),label:knowledgeBases.find(kb=>knowledgeBaseRef(kb)===id)?.name || id,onRemove:()=>onToggleKB(id)})),
    ...selectedBookReferences.map((book): ContextTreeItem => ({
      key: `book-${book.bookId}`,
      icon: BookOpen,
      kind: t("Book"),
      label: `${book.bookTitle} (${book.pages.length})`,
      onRemove: () => onRemoveBookReference(book.bookId),
    })),
    ...selectedReadingReferences.map((material): ContextTreeItem => ({
      key: `reading-${material.materialId}-r${material.revision}`,
      icon: BookMarked,
      kind: t("Reading"),
      label: `${material.materialTitle} (${material.units.length})`,
      onRemove: onRemoveReadingReference
        ? () => onRemoveReadingReference(material.materialId)
        : undefined,
    })),
    ...notebookReferenceGroups.map((group): ContextTreeItem => ({
      key: `nb-${group.notebookId}`,
      icon: BookOpen,
      kind: t("Notebook"),
      label: `${group.notebookName} (${group.count})`,
      onRemove: () => onRemoveNotebook(group.notebookId),
    })),
    ...selectedHistorySessions.map((session): ContextTreeItem => ({
      key: `hist-${session.sessionId}`,
      icon: MessageSquare,
      kind: t("Chat History"),
      label: session.title,
      onRemove: () => onRemoveHistory(session.sessionId),
    })),
    ...selectedAgentSessions.map((session): ContextTreeItem => ({
      key: `agent-${session.sessionId}`,
      icon: Bot,
      kind: t("My Agents"),
      label: session.title,
      onRemove: () => onRemoveAgent(session.sessionId),
    })),
    ...selectedQuestionEntries.map((entry): ContextTreeItem => ({
      key: `q-${entry.id}`,
      icon: ClipboardList,
      kind: t("Question Bank"),
      label: entry.question,
      onRemove: () => onRemoveQuestion(entry.id),
    })),
    ...(selectedPersona
      ? [
          {
            key: "persona",
            icon: UserRound,
            kind: t("Persona"),
            label: selectedPersona,
            onRemove: onClearPersona,
          } satisfies ContextTreeItem,
        ]
      : []),
    ...selectedMemoryFiles.map((file): ContextTreeItem => ({
      key: `mem-${file}`,
      icon: Brain,
      kind: t("Memory"),
      label: file === "summary" ? t("Summary") : t("Profile"),
      onRemove: () => onToggleMemoryFile(file),
    })),
  ];

  const selectedKnowledgeNames = selectedKnowledgeBases.map(
    (id) => knowledgeBases.find((kb) => knowledgeBaseRef(kb) === id)?.name || id,
  );
  // 选中的知识库现在位于"资源"触发器旁，
  // 不再占据文本域上方的一行。
  const contextChips = contextTreeItems.filter((item) => !item.key.startsWith("kb-"));
  // 托盘中的模式、技能与连接器直接开启消息本身，而不是加入附件：
  // 它们表达如何回答，而不是读什么。模式排在最前，如同一条命令。
  const modeToken: LeadToken[] =
    modeInTray && activeCap.value
      ? [
          {
            key: `mode:${activeCap.value}`,
            icon: modeIcon(activeCap),
            kind: t("Mode"),
            label: capabilityLabel(activeCap),
            onRemove: () => handleSelectCapability(""),
          },
        ]
      : [];
  const trayMode: TrayMode | undefined = modeInTray
    ? { capabilities, value: activeCap.value, onChange: handleSelectCapability }
    : undefined;
  // 创建模式自己的标签显示为"Create Skill"/"Create Persona"，
  // 且排在模式令牌之前：选择类型已经强制把模式切回普通聊天
  // （见 `trayCreate.onChange`），两者永不共存，
  // 但这样能保证之后一选择模式就立即保持正确顺序——
  // 而选择模式本身也会清除创建模式（父组件中的 `onSelectCapability`）。
  const createKindDef = isCreationKind(createTarget) ? CREATE_KINDS[createTarget] : null;
  const createToken: LeadToken[] =
    onCreateTargetChange && createKindDef
      ? [
          {
            key: `create:${createKindDef.kind}`,
            icon: PencilRuler,
            kind: t("Create"),
            prefix: t("Create"),
            label: t(createKindDef.labelKey),
            onRemove: () => onCreateTargetChange(null),
          },
        ]
      : [];
  const trayCreate: TrayCreate | undefined = onCreateTargetChange
    ? {
        value: createTarget,
        onChange: (kind) => {
          onCreateTargetChange(kind);
          // 创建模式只在普通聊天循环中才有意义。
          if (kind) handleSelectCapability("");
        },
      }
    : undefined;
  const leadTokens: LeadToken[] = [
    ...createToken,
    ...modeToken,
    ...(resourceSelection && onResourceSelectionChange
      ? [
          ...resourceSelection.skills.map((id): LeadToken => ({
            key: `skill:${id}`,
            icon: Wand2,
            kind: t("Skills"),
            label: resourceCatalog?.skills.find((option) => option.id === id)?.name || id,
            onRemove: () =>
              onResourceSelectionChange({
                ...resourceSelection,
                skills: resourceSelection.skills.filter((value) => value !== id),
              }),
          })),
          ...resourceSelection.mcp.map((id): LeadToken => ({
            key: `mcp:${id}`,
            icon: Plug,
            kind: t("composer.tray.connectors"),
            label: resourceCatalog?.mcp.find((option) => option.id === id)?.name || id,
            onRemove: () =>
              onResourceSelectionChange({
                ...resourceSelection,
                mcp: resourceSelection.mcp.filter((value) => value !== id),
              }),
          })),
        ]
      : []),
  ];
  const answerMode: AnswerModeProps | undefined =
    onPersonaSelectionChange || onAnswerByChange
      ? {
          persona: onPersonaSelectionChange
            ? { value: personaSelection ?? "", onChange: onPersonaSelectionChange }
            : undefined,
          answerers: onAnswerByChange
            ? {
                value: answerBy,
                onChange: onAnswerByChange,
                partners,
                agents: connectedAgents,
                loading: partnersLoading,
                error: partnerLoadError,
              }
            : undefined,
          // `/persona` 打开此列表；仅当父组件能听到它关闭时才传入。
          open: onPersonaSelectorOpenChange ? Boolean(personaSelectorOpen) : undefined,
          onOpenChange: onPersonaSelectorOpenChange,
        }
      : undefined;
  // 与伙伴协作：Lore 仍然回答，只是先向他们提问。
  const partnerLinks: PartnerLinkProps | undefined =
    onSelectAgent || onSelectPartner || onSelectPartnerGroup
      ? {
          agents:
            onSelectAgent && connectedAgents.length
              ? {
                  options: connectedAgents,
                  selected: selectedAgent,
                  onSelect: onSelectAgent,
                  budget: subagentBudget,
                  onBudgetChange: onSubagentBudgetChange,
                }
              : undefined,
          partners: onSelectPartner
            ? {
                options: partners,
                selected: selectedPartner,
                onSelect: onSelectPartner,
                loading: partnersLoading,
                error: partnerLoadError,
              }
            : undefined,
          groups: onSelectPartnerGroup
            ? {
                options: partnerGroups,
                selected: selectedPartnerGroup,
                onSelect: onSelectPartnerGroup,
                loading: groupsLoading,
                error: groupLoadError,
              }
            : undefined,
        }
      : undefined;

  const handleManualSend = useCallback(() => {
    if (isConfigBlocked) {
      // 不要静默失败——展示配置卡片，让用户知道需要先确认设置。
      onRequestConfigConfirm();
      return;
    }
    if (!canSend) return;
    const content = inputHandleRef.current?.getValue() || "";
    doSend(content);
  }, [canSend, doSend, isConfigBlocked, onRequestConfigConfirm]);

  // 一个按钮，因此一个处理器：轮中同一控件用于取消——
  // 除非轮次正在等待用户，此时发送正是它继续的方式。
  const handleSendButtonClick = useCallback(() => {
    if (streamingBlocksSend) {
      onCancelStreaming();
      return;
    }
    handleManualSend();
  }, [handleManualSend, streamingBlocksSend, onCancelStreaming]);

  const sendLabel =
    sendState === "streaming"
      ? t("Stop generating")
      : awaitingUserReply
        ? t("Send answer")
        : queuing
          ? t("Queue message")
          : t("Send");
  const sendTitle =
    sendState === "blocked"
      ? t("Confirm settings on the right to send.")
      : sendLabel;

  // 面板只放参考资料；技能、连接器与回答方式在输入框下方的托盘中。
  // 未提供的目录保持隐藏。
  const resourceItems: ComposerResourceItem[] = [];
  if (taskSessionId || onDraftTaskIdsChange) {
    resourceItems.push({
      key: "tasks",
      group: "Reference materials",
      label: t("tasks.linked"),
      icon: ClipboardList,
      count: linkedTaskIds.length,
      summary: linkedTaskIds.length ? `${linkedTaskIds.length} ${t("selected")}` : undefined,
      node: (
        <TaskLinkSelector
          sessionId={taskSessionId}
          workspaceId={workspaceId ?? ""}
          draftTaskIds={draftTaskIds}
          onDraftChange={onDraftTaskIdsChange}
          onLinked={() => {
            taskPanelPending.current = true;
          }}
        />
      ),
    });
  }
  if (onToggleKB) {
    resourceItems.push({
      key: "knowledge",
      group: "Reference materials",
      summary: selectedKnowledgeBases.length
        ? `${selectedKnowledgeBases.length} ${t("selected")}`
        : knowledgeBases.length > 0
          ? t("Default")
          : t("No KB"),
      onClear: selectedKnowledgeBases.length
        ? () => [...selectedKnowledgeBases].forEach(onToggleKB)
        : undefined,
      label: t("Knowledge"),
      icon: Database,
      count: selectedKnowledgeBases.length,
      node: (
        <KnowledgeSelector
          knowledgeBases={knowledgeBases}
          selected={selectedKnowledgeBases}
          onToggle={onToggleKB}
          embedded
        />
      ),
    });
  }

  const trayEndContent = modelSelectorInTray ? (
    <div className="dt-tray-menu is-end flex min-w-0 items-center gap-0.5">
      {trayEnd}
      <ModelSelector
        compact
        options={llmOptions}
        activeDefault={activeLLMDefault}
        value={llmSelection}
        loading={llmOptionsLoading}
        error={llmOptionsError}
        onChange={handleSelectLLM}
        onSelectReasoning={handleSelectModelReasoning}
        onRefresh={onRefreshLLMOptions}
      />
    </div>
  ) : trayEnd;
  const composerAnswers = attachments.flatMap((file, index) => {
    const payload = readAnswerAttachment(file);
    return payload ? [{ payload, index }] : [];
  });

  return (
    <div
      ref={composerRef}
      className={`relative ${spaceMenuOpen || personaSelectorOpen ? "z-[61]" : "z-20"} mx-auto w-full shrink-0 ${
        // 停靠在面板中：面板就是边框，输入框保持窄边距，
        // 而不是页面的宽留白。
        docked ? "px-3 pb-3 pt-1" : `px-6 pb-7 ${hasMessages ? "pt-1 max-w-[960px]" : "max-w-[768px]"}`
      }`}
      style={{
        transition: "max-width 650ms cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {hasMessages && !docked && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-transparent to-[var(--background)]/72" />
      )}

      <div className="relative">
        <div
          className={`${styles.surface} dt-composer-surface relative rounded-[26px] border bg-[var(--card)] shadow-[0_1px_2px_rgba(0,0,0,0.025),0_10px_28px_-10px_rgba(0,0,0,0.08)] transition-colors ${
            dragging
              ? "border-[var(--primary)] bg-[var(--primary)]/[0.03]"
              : "border-[var(--border)]/55"
          }`}
          onDragEnter={onDragEnter}
          onDragLeave={onDragLeave}
          onDragOver={onDragOver}
          onDrop={onDrop}
          data-drag-counter={dragCounter.current}
        >
          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[26px] border-2 border-dashed border-[var(--primary)]/50 bg-[var(--primary)]/[0.04]">
              <div className="flex flex-col items-center gap-1 text-[var(--primary)]">
                <Paperclip size={22} strokeWidth={1.6} />
                <span className="text-[13px] font-medium">
                  {t("Drop files here")}
                </span>
                <span className="text-[11px] text-[var(--primary)]/70">
                  {t("Images, Office docs, code & text")}
                </span>
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT}
            onChange={handleFileInputChange}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileInputChange}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
          />

          {inputHeader}
          {composerAnswers.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 px-3 pt-2">
              {composerAnswers.map(({ payload, index }) => (
                <span
                  key={`answer-${index}`}
                  id={answerAnchorId(undefined, payload.question_id)}
                  className="inline-flex max-w-full items-start gap-1 rounded-lg border border-[var(--border)]/70 bg-[var(--secondary)] px-2 py-1 text-[12px] text-[var(--foreground)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      scrollToAnchor(
                        questionAnchorId(
                          payload.source_message_id,
                          payload.question_id,
                        ),
                      )
                    }
                    className="min-w-0 text-left hover:underline"
                  >
                    <span className="block max-w-[280px] truncate text-[10.5px] leading-tight text-[var(--muted-foreground)]">
                      {payload.question || payload.question_id}
                    </span>
                    <span className="block max-w-[280px] truncate">
                      {answerSnippet(payload.answer)}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={t("Remove")}
                    onClick={() => onRemoveAttachment(index)}
                    className="shrink-0 rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                  >
                    <X size={12} strokeWidth={2} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {attachments.map((file, index) =>
            isQuoteAttachment(file) ? (
              <QuotedPassage
                key={`quote-${index}`}
                quote={quoteText(file)}
                onRemove={() => onRemoveAttachment(index)}
              />
            ) : null,
          )}
          <SelectedResources items={contextChips}/>
          <AttachmentProcessingStatus items={attachmentProcessing} />
          {inputFooter}
          <ComposerInput
            ref={inputHandleRef}
            textareaRef={textareaRef}
            isVisualizeMode={isVisualizeMode}
            isStreaming={streamingBlocksSend}
            canSendEmpty={hasReferences}
            onSend={doSend}
            onInputChange={handleInputChange}
            onPaste={onPaste}
            connectedAgents={connectedAgents}
            selectedAgent={selectedAgent}
            onSelectAgent={onSelectAgent}
            selectedCounts={spaceSelectionCounts}
            knowledgeAvailable={false}
            personaAvailable={!onPersonaSelectionChange}
            onSelectAttach={handlePickFiles}
            agentsAvailable={agentsAvailable}
            onSelectNotebookPicker={onSelectNotebookPicker}
            onSelectBookPicker={onSelectBookPicker}
            onSelectReadingPicker={onSelectReadingPicker}
            onSelectHistoryPicker={onSelectHistoryPicker}
            onSelectAgentsPicker={onSelectAgentsPicker}
            onSelectQuestionBankPicker={onSelectQuestionBankPicker}
            onSelectPersonaPicker={onSelectPersonaPicker}
            onSelectMemoryPicker={onSelectMemoryPicker}
            onOpenPersonaSelector={
              onPersonaSelectionChange && onPersonaSelectorOpenChange
                ? () => onPersonaSelectorOpenChange(true)
                : undefined
            }
            replyLanguageOverride={replyLanguageOverride}
            replyLanguageOptions={replyLanguageOptions}
            replyLanguageDefaultLabel={replyLanguageDefaultLabel}
            replyLanguageDisabled={replyLanguageDisabled}
            onReplyLanguageChange={onReplyLanguageChange}
            languagePickerBelow={!hasMessages && !docked}
            placeholder={inputPlaceholder ?? (createKindDef ? t(createKindDef.placeholderKey) : undefined)}
            placeholderCompletion={inputPlaceholderCompletion}
            minHeight={hasMessages || docked ? 28 : 64}
            lead={leadTokens}
          />

          {attachmentError && (
            <div className="px-4 pb-2 text-[11px] text-red-600">
              {attachmentError}
            </div>
          )}

          {recorder.error && (
            <div role="alert" className="px-4 pb-2 text-[11px] text-red-600">
              {recorder.error}
            </div>
          )}

          {/* Claude 风格的无边框工具栏：与输入区之间没有分隔线，
              没有药丸形边框——安静的文字/图标按钮，悬停时浮现。 */}
          <div className="px-3 pb-2 pt-0.5">
            <div className={styles.toolbar}>
              <div className={styles.context}>
                {
                  <ComposerResources
                    selectedCount={contextTreeItems.length}
                    items={resourceItems}
                    open={spaceMenuOpen}
                    requestedKey={requestedResourceKey}
                    onOpenChange={(open) => {
                      onSetSpaceMenuOpen(open);
                      if (!open) setRequestedResourceKey(undefined);
                    }}
                    onBack={() => setRequestedResourceKey(undefined)}
                    triggerRef={spaceBtnRef}
                    panelRef={spaceMenuRef}
                    materials={(query) => (
                      <ChatSpaceMenu
                        onTakePhoto={() => cameraInputRef.current?.click()}
                        variant="resources"
                        query={query}
                        selectedCounts={spaceSelectionCounts}
                        knowledgeAvailable={false}
                        personaAvailable={!onPersonaSelectionChange}
                        agentsAvailable={agentsAvailable}
                        readingAvailable={Boolean(onSelectReadingPicker)}
                        onSelectItem={(key) => {
                          onSetSpaceMenuOpen(false);
                          if (key === "attach") handlePickFiles();
                          else if (key === "chat_history")
                            onSelectHistoryPicker();
                          else if (key === "my_agents") onSelectAgentsPicker();
                          else if (key === "books") onSelectBookPicker();
                          else if (key === "reading") onSelectReadingPicker?.();
                          else if (key === "notebooks") onSelectNotebookPicker();
                          else if (key === "question_bank")
                            onSelectQuestionBankPicker();
                          else if (key === "persona") onSelectPersonaPicker();
                          else if (key === "memory") onSelectMemoryPicker();
                        }}
                      />
                    )}
                  />
                }

                {selectedKnowledgeNames.length > 0 ? (
                  <ComposerKnowledgeChip
                    names={selectedKnowledgeNames}
                    onOpen={() => {
                      setRequestedResourceKey("knowledge");
                      onSetSpaceMenuOpen(true);
                    }}
                    onRemove={
                      selectedKnowledgeBases.length === 1 && onToggleKB
                        ? () => onToggleKB(selectedKnowledgeBases[0])
                        : undefined
                    }
                  />
                ) : null}

                {showCapabilityChip && !modeInTray && (
                  <div className="relative min-w-0 max-w-full">
                    <Tooltip label={capabilityLabel(activeCap)} suppressed={capMenuOpen} side="top">
                      <button
                        ref={capBtnRef}
                        aria-haspopup="menu"
                        aria-expanded={capMenuOpen}
                        onClick={() => onSetCapMenuOpen((v) => !v)}
                        aria-label={capabilityLabel(activeCap)}
                        className={`inline-flex h-8 max-w-full items-center rounded-lg px-2 text-[14px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
                          capMenuOpen
                            ? "bg-[var(--primary)]/10 text-[var(--primary)]"
                            : "text-[var(--foreground)] hover:bg-[var(--muted)]/55"
                        }`}
                      >
                        <CapIcon size={16} strokeWidth={1.7} className="shrink-0" />
                        <span className="ml-1.5 inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                          <span className="min-w-0 truncate">{capabilityLabel(activeCap)}</span>
                          <ChevronDown size={13} strokeWidth={2} className={`shrink-0 transition-transform duration-200 ${capMenuOpen ? "rotate-180" : ""}`} />
                        </span>
                      </button>
                    </Tooltip>

                    {capMenuOpen && (
                      <div
                        ref={capMenuRef}
                        className="dt-popup-up absolute bottom-full left-0 z-50 mb-1.5 w-[260px] overflow-visible rounded-xl border border-[var(--border)] bg-[var(--popover)] py-1 shadow-lg backdrop-blur-md"
                      >
                        {capabilities
                          .filter((cap) => !cap.secondary && !cap.legacy)
                          .map((cap) => (
                            <CapMenuItem
                              key={cap.value}
                              cap={cap}
                              selected={activeCap.value === cap.value}
                              onSelect={handleSelectCapability}
                            />
                          ))}
                        {(() => {
                          const loopCaps = capabilities.filter(
                            (cap) => cap.secondary && !cap.legacy,
                          );
                          if (loopCaps.length === 0) return null;
                          const loopSelected = loopCaps.some(
                            (cap) => cap.value === activeCap.value,
                          );
                          return (
                            <div
                              className="group/more relative"
                              onMouseEnter={() => setMoreCapsOpen(true)}
                              onMouseLeave={() => setMoreCapsOpen(false)}
                              onFocus={() => setMoreCapsOpen(true)}
                              onBlur={(event) => {
                                const next = event.relatedTarget;
                                if (
                                  !next ||
                                  !event.currentTarget.contains(next as Node)
                                ) {
                                  setMoreCapsOpen(false);
                                }
                              }}
                            >
                              <button
                                type="button"
                                aria-haspopup="menu"
                                aria-expanded={moreCapsOpen}
                                onClick={() => setMoreCapsOpen((open) => !open)}
                                className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors ${
                                  moreCapsOpen
                                    ? "bg-[var(--muted)]/45"
                                    : "group-hover/more:bg-[var(--muted)]/45"
                                } ${
                                  loopSelected && !moreCapsOpen
                                    ? "bg-[var(--primary)]/[0.06]"
                                    : ""
                                }`}
                              >
                                <Sparkles
                                  size={15}
                                  strokeWidth={1.7}
                                  className={`shrink-0 ${loopSelected ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]"}`}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[12.5px] font-medium leading-snug text-[var(--foreground)]">
                                    {t("More Capabilities")}
                                  </div>
                                  <div className="truncate text-[11px] leading-snug text-[var(--muted-foreground)]">
                                    {t("Agent-loop driven modes")}
                                  </div>
                                </div>
                                <ChevronRight
                                  size={14}
                                  strokeWidth={2}
                                  className="shrink-0 text-[var(--muted-foreground)]"
                                />
                              </button>
                              {/* 右侧弹出层。``pl-1.5`` 是指针桥梁，
                                让光标能跨过间隙而不丢失悬停；
                                点击/聚焦也会打开它，照顾触屏和键盘。 */}
                              <div
                                className={`absolute bottom-0 left-full z-50 pl-1.5 transition-opacity duration-150 ${
                                  moreCapsOpen
                                    ? "visible opacity-100"
                                    : "invisible opacity-0"
                                }`}
                              >
                                <div className="w-[240px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover)] py-1 shadow-lg backdrop-blur-md">
                                  {loopCaps.map((cap) => (
                                    <CapMenuItem
                                      key={cap.value}
                                      cap={cap}
                                      selected={activeCap.value === cap.value}
                                      onSelect={handleSelectCapability}
                                    />
                                  ))}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

              </div>

              <div className={styles.actions}>
                {!modelSelectorInTray ? (
                  <ModelSelector
                    options={llmOptions}
                    activeDefault={activeLLMDefault}
                    value={llmSelection}
                    loading={llmOptionsLoading}
                    error={llmOptionsError}
                    onChange={handleSelectLLM}
                    onSelectReasoning={handleSelectModelReasoning}
                    onRefresh={onRefreshLLMOptions}
                  />
                ) : null}

                {contextBudget ? <ContextBudgetChip budget={contextBudget} /> : null}

                {(controls?.voice !== false || recorder.state !== "idle") && <Tooltip
                  label={recorder.state === "recording" ? t("Stop recording") : t("Record voice")}
                  description={recorder.error || undefined}
                  side="top"
                >
                  <button
                    type="button"
                    onClick={recorder.toggle}
                    disabled={recorder.state === "transcribing" || isStreaming}
                    className={`group relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-[background-color,color,transform] duration-150 active:scale-90 disabled:opacity-40 ${
                      recorder.state === "recording"
                        ? "bg-red-500/15 text-red-500"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/55 hover:text-[var(--foreground)]"
                    }`}
                    aria-label={recorder.state === "recording" ? t("Stop recording") : t("Record voice")}
                  >
                    {recorder.state === "recording" && (
                      <span className="pointer-events-none absolute inset-0 rounded-[10px] border border-red-500/40 animate-pulse" />
                    )}
                    {recorder.state === "transcribing" ? (
                      <Loader2
                        size={16}
                        strokeWidth={1.9}
                        className="animate-spin"
                      />
                    ) : (
                      <Mic size={16} strokeWidth={1.9} />
                    )}
                  </button>
                </Tooltip>}

                {/* 你按下的就是正在工作的，也是你按下用来停止的——
                    整轮对话只有一个元素，按钮因此在点击瞬间
                    永不会从光标底下换掉。图标在原位交叉淡入
                    箭头→方块（两者堆叠在同一网格单元），
                    进度环移到周界上，在那里可以旋转而不与方块争抢空间。 */}
                {queuing && hasIntent ? (
                  <Tooltip label={t("Stop generating")} side="top">
                    <button
                      type="button"
                      onClick={onCancelStreaming}
                      aria-label={t("Stop generating")}
                      className="relative ml-1 inline-grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--muted-foreground)] ring-1 ring-inset ring-[var(--border)] transition-colors hover:text-[var(--foreground)] active:scale-95"
                    >
                      <span className="pointer-events-none absolute -inset-[3px] rounded-full border-2 border-[color-mix(in_srgb,var(--primary)_15%,transparent)] border-t-[var(--primary)] animate-spin" />
                      <Square size={10} strokeWidth={2.6} className="fill-current" />
                    </button>
                  </Tooltip>
                ) : null}
                <Tooltip label={sendTitle} side="top">
                  <button
                    type="button"
                    onClick={handleSendButtonClick}
                    disabled={sendState === "idle"}
                    className={`group relative ml-1 inline-grid h-8 w-8 shrink-0 place-items-center rounded-full transition-[background-color,box-shadow,transform] duration-200 active:scale-95 ${SEND_STATE_CLASS[sendState]}`}
                    aria-label={sendLabel}
                  >
                    {sendState === "streaming" && (
                      // 位于底色之外，"仍在工作"一眼可辨，
                      // 悬停时变暗，把控件交还给"停止"角色。
                      <span className="pointer-events-none absolute -inset-[3px] rounded-full border-2 border-[color-mix(in_srgb,var(--primary)_15%,transparent)] border-t-[var(--primary)] animate-spin transition-opacity group-hover:opacity-30" />
                    )}
                    <ArrowUp
                      size={16}
                      strokeWidth={2.5}
                      className={`col-start-1 row-start-1 transition-[opacity,transform] duration-200 ${
                        sendState === "streaming"
                          ? "scale-50 opacity-0"
                          : "scale-100 opacity-100"
                      }`}
                    />
                    <Square
                      size={10}
                      strokeWidth={2.6}
                      className={`col-start-1 row-start-1 fill-current transition-[opacity,transform] duration-200 ${
                        sendState === "streaming"
                          ? "scale-100 opacity-100"
                          : "scale-50 opacity-0"
                      }`}
                    />
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>
        </div>
        {trayMode || (resourceCatalog && resourceSelection && onResourceSelectionChange) || trayCreate || answerMode || partnerLinks || trayEnd || modelSelectorInTray ? (
          <ComposerTray
            controls={controls}
            placement={hasMessages || docked ? "up" : "down"}
            mode={trayMode}
            resources={
              resourceCatalog && resourceSelection && onResourceSelectionChange
                ? { catalog: resourceCatalog, selection: resourceSelection, onChange: onResourceSelectionChange }
                : undefined
            }
            create={trayCreate}
            partners={partnerLinks}
            answer={answerMode}
            end={trayEndContent}
          />
        ) : null}
      </div>
    </div>
  );
});
