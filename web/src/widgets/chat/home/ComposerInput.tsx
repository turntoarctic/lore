import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { Bot, Check, Languages, UserRound } from "lucide-react";
import ChatSpaceMenu from "@/widgets/chat/space/LazyChatSpaceMenu";
import type { ChatSpaceSelectionCounts } from "@/widgets/chat/space/ChatSpaceMenu";
import { agentGlyph } from "@/widgets/agents/agent-icons";
import { shouldSubmitOnEnter } from "@/utils/composer-keyboard";
import { useAutoSizedTextarea } from "@/utils/use-auto-sized-textarea";
import { useImeComposing } from "@/utils/use-ime-composing";
import { ComposerLead, type LeadToken } from "./ComposerLead";

/** 前导横带会超出其令牌自身的内边距；文本在其后隔一个间隙开始。 */
const LEAD_BLEED = 6;
const LEAD_GAP = 4;

interface ComposerInputProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  isVisualizeMode: boolean;
  isStreaming?: boolean;
  // 为 true 时父组件已排队附件/引用，即使正文为空也接受发送。
  // 没有它，纯附件消息按 Enter 会静默地什么也不做。
  canSendEmpty: boolean;
  onSend: (content: string) => boolean | void;
  onInputChange: (content: string) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  selectedCounts: ChatSpaceSelectionCounts;
  /**
   * 在 @ 菜单中隐藏知识库入口。知识库现在位于工具栏的
   * KnowledgeSelector 标签中，因此目前恒为 false——
   * 保留为 prop 以备某个界面想要找回 @ 入口。
   */
  knowledgeAvailable: boolean;
  /** 隐藏人设入口（主聊天中：人设有自己的选择器）。 */
  personaAvailable: boolean;
  /**
   * 可通过 ``@`` 提及选择的已连接子智能体。提供时，``@``
   * 打开智能体选择器（主聊天行为）而不是 Space 菜单；
   * 省略它的界面（如测验追问）在 @ 时仍打开 Space 菜单。
   */
  connectedAgents?: { name: string; kind?: string }[];
  selectedAgent?: string | null;
  onSelectAgent?: (name: string | null) => void;
  onSelectAttach: () => void;
  onSelectKnowledge?: () => void;
  onSelectNotebookPicker: () => void;
  onSelectBookPicker: () => void;
  onSelectReadingPicker?: () => void;
  onSelectHistoryPicker: () => void;
  onSelectAgentsPicker?: () => void;
  /** 隐藏"我的智能体"入口（如测验追问界面）。 */
  agentsAvailable?: boolean;
  onSelectQuestionBankPicker: () => void;
  onSelectPersonaPicker: () => void;
  onSelectMemoryPicker: () => void;
  /**
   * 从 `/persona` 打开会话人设选择器。没有会话人设的界面
   * （如测验追问）省略此命令。
   */
  onOpenPersonaSelector?: () => void;
  /** 当前对话的回复语言选择。为 null 时跟随账户默认值。 */
  replyLanguageOverride?: string | null;
  replyLanguageOptions?: readonly { value: string; label: string }[];
  replyLanguageDefaultLabel?: string;
  replyLanguageDisabled?: boolean;
  onReplyLanguageChange?: (value: string) => void;
  languagePickerBelow?: boolean;
  /**
   * 覆盖默认占位符。未设置时回退到
   * 主聊天（"How can I help you today?"）/ 可视化的默认值。
   */
  placeholder?: string;
  /**
   * 输入框为空时一行 Tab 可接受的内容。
   *
   * 掌握度学习界面会提供一个学习者可以提出的问题；读完再亲手敲一遍
   * 恰是这项提议想省掉的功夫，因此让 Tab 接受它。仅在输入框为空时生效——
   * 越过第一个字符后学习者在写自己的问题，在那里抢走 Tab
   * 会破坏把焦点移出输入框的操作。
   */
  placeholderCompletion?: string;
  /**
   * 文本域最小高度（像素）。自适应大小的 hook 会在用户输入时
   * 让文本域超过此值继续生长。空状态输入框上调了此值，
   * 使静置的框看起来亲切而不是局促。
   */
  minHeight?: number;
  /**
   * 本条消息所用的内容——托盘中选的技能与连接器——写在文本开头。
   * 在最开头按退格标记最后一个，再按一次退格移除它。
   */
  lead?: LeadToken[];
}

export interface ComposerInputHandle {
  clear: () => void;
  getValue: () => string;
  /**
   * 以编程方式替换文本域内容（``AskUserOptions`` 标签的点击处理器使用——
   * 选中一个选项、预填输入框，交给用户编辑/发送，
   * 而不是自动发出消息）。
   */
  setValue: (value: string) => void;
}

export function shouldOpenAtPopup(value: string, cursorPos: number): boolean {
  const prefix = value.slice(0, cursorPos);
  return /(^|\s)@[^\s]*$/.test(prefix);
}

export function stripTrailingAtMention(value: string): string {
  return value.replace(/(^|\s)@[^\s]*$/, "$1").replace(/\s+$/, "");
}

/** 尾随 ``@`` 之后输入的文本（智能体提及查询），或 ""。 */
export function atMentionQuery(value: string, cursorPos: number): string {
  const match = /(^|\s)@([^\s]*)$/.exec(value.slice(0, cursorPos));
  return match ? match[2] : "";
}

type SlashCommand = "persona" | "language";

/** 斜杠命令只在输入框开头匹配。 */
export function matchingSlashCommands(
  value: string,
  cursorPos: number,
  enabled: readonly SlashCommand[] = ["persona", "language"],
): SlashCommand[] {
  const match = /^\/([a-z]*)$/i.exec(value.slice(0, cursorPos));
  if (!match) return [];
  const query = match[1].toLowerCase();
  return enabled.filter((command) => command.startsWith(query));
}

export function shouldOpenSlashPopup(
  value: string,
  cursorPos: number,
): boolean {
  return matchingSlashCommands(value, cursorPos).length > 0;
}

export const ComposerInput = memo(
  forwardRef<ComposerInputHandle, ComposerInputProps>(function ComposerInput(
    {
      textareaRef,
      isVisualizeMode,
      isStreaming = false,
      canSendEmpty,
      onSend,
      onInputChange,
      onPaste,
      selectedCounts,
      knowledgeAvailable,
      personaAvailable,
      connectedAgents = [],
      selectedAgent = null,
      onSelectAgent,
      onSelectAttach,
      onSelectKnowledge,
      onSelectNotebookPicker,
      onSelectBookPicker,
      onSelectReadingPicker,
      onSelectHistoryPicker,
      onSelectAgentsPicker,
      agentsAvailable = true,
      onSelectQuestionBankPicker,
      onSelectPersonaPicker,
      onSelectMemoryPicker,
      onOpenPersonaSelector,
      replyLanguageOverride = null,
      replyLanguageOptions = [],
      replyLanguageDefaultLabel = "English",
      replyLanguageDisabled = false,
      onReplyLanguageChange,
      languagePickerBelow = false,
      placeholder,
      placeholderCompletion,
      minHeight = 28,
      lead = [],
    },
    ref,
  ) {
    const { t } = useTranslation();
    const [input, setInput] = useState("");
    const [leadWidth, setLeadWidth] = useState(0);
    const [armed, setArmed] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const indent = lead.length && leadWidth ? leadWidth - LEAD_BLEED + LEAD_GAP : 0;
    const [showAtPopup, setShowAtPopup] = useState(false);
    const [showSlashPopup, setShowSlashPopup] = useState(false);
    const [slashCommands, setSlashCommands] = useState<SlashCommand[]>([]);
    const [activeSlashIndex, setActiveSlashIndex] = useState(0);
    const [showLanguagePopup, setShowLanguagePopup] = useState(false);
    const [activeLanguageIndex, setActiveLanguageIndex] = useState(0);
    const [atQuery, setAtQuery] = useState("");
    const slashListId = useId();
    const languageListId = useId();
    const availableSlashCommands = useMemo<SlashCommand[]>(() => [
      ...(onOpenPersonaSelector ? ["persona" as const] : []),
      ...(onReplyLanguageChange && !replyLanguageDisabled ? ["language" as const] : []),
    ], [onOpenPersonaSelector, onReplyLanguageChange, replyLanguageDisabled]);
    const languageChoices = useMemo(() => [
      {
        value: "",
        label: `${t("Account default")} (${replyLanguageDefaultLabel})`,
      },
      ...replyLanguageOptions,
    ], [replyLanguageDefaultLabel, replyLanguageOptions, t]);
    // 主聊天传入 ``onSelectAgent`` → ``@`` 选择已连接智能体。
    // 其他界面（测验追问）省略它，在 @ 时保持 Space 菜单。
    const agentMentionMode = Boolean(onSelectAgent);
    const filteredAgents = useMemo(
      () =>
        agentMentionMode
          ? connectedAgents.filter((agent) =>
              agent.name.toLowerCase().includes(atQuery.toLowerCase()),
            )
          : [],
      [agentMentionMode, atQuery, connectedAgents],
    );

    // 最新文本由 change 处理器镜像到 ref 中（绝不在渲染期间更新）。
    // @space 处理器与命令式句柄读取这个 ref，使其标识在按键间保持稳定，
    // 让 ChatSpaceMenu 上的 `memo` 能在 `showAtPopup` 不变时
    // 真正跳过重渲染。
    const inputRef = useRef("");
    const { isComposingRef, onCompositionStart, onCompositionEnd } =
      useImeComposing();
    // 始终同时更新 state 与 ref 的辅助函数，让两者不会漂移。
    const setInputBoth = useCallback((value: string) => {
      inputRef.current = value;
      setInput(value);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        clear: () => {
          setInputBoth("");
          onInputChange("");
        },
        getValue: () => inputRef.current,
        setValue: (value: string) => {
          const text = value ?? "";
          setInputBoth(text);
          onInputChange(text);
          // 聚焦并把光标移到末尾，用户可以立即编辑或按 Enter 发送。
          const el = textareaRef.current;
          if (el) {
            requestAnimationFrame(() => {
              el.focus();
              el.setSelectionRange(text.length, text.length);
            });
          }
        },
      }),
      [setInputBoth, onInputChange, textareaRef],
    );

    useAutoSizedTextarea(textareaRef, input, { min: minHeight, max: 200 });

    const updateSlashPopup = useCallback((value: string, cursorPos: number) => {
      const matches = matchingSlashCommands(value, cursorPos, availableSlashCommands);
      setSlashCommands(matches);
      setActiveSlashIndex(0);
      setShowSlashPopup(matches.length > 0);
      setShowLanguagePopup(false);
    }, [availableSlashCommands]);

    const handleInputChange = useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const value = e.target.value;
        const cursorPos = e.target.selectionStart ?? value.length;
        setArmed(false);
        setInputBoth(value);
        onInputChange(value);
        const atOpen = shouldOpenAtPopup(value, cursorPos);
        setShowAtPopup(atOpen);
        setAtQuery(atOpen ? atMentionQuery(value, cursorPos) : "");
        updateSlashPopup(value, cursorPos);
      },
      [setInputBoth, onInputChange, updateSlashPopup],
    );

    const handleTextareaClick = useCallback(
      (e: React.MouseEvent<HTMLTextAreaElement>) => {
        const target = e.currentTarget;
        const cursorPos = target.selectionStart ?? target.value.length;
        const atOpen = shouldOpenAtPopup(target.value, cursorPos);
        setShowAtPopup(atOpen);
        setAtQuery(atOpen ? atMentionQuery(target.value, cursorPos) : "");
        updateSlashPopup(target.value, cursorPos);
      },
      [updateSlashPopup],
    );

    const handleSelectSlashCommand = useCallback((command: SlashCommand) => {
      // 命令文本永远不会成为发给模型的消息的一部分。
      setInputBoth("");
      onInputChange("");
      setShowSlashPopup(false);
      setSlashCommands([]);
      if (command === "persona") {
        onOpenPersonaSelector?.();
        return;
      }
      const selectedIndex = languageChoices.findIndex(
        (choice) => choice.value === (replyLanguageOverride ?? ""),
      );
      setActiveLanguageIndex(Math.max(0, selectedIndex));
      setShowLanguagePopup(true);
      textareaRef.current?.focus();
    }, [setInputBoth, onInputChange, onOpenPersonaSelector, languageChoices, replyLanguageOverride, textareaRef]);

    const handleSelectReplyLanguage = useCallback((value: string) => {
      setShowLanguagePopup(false);
      onReplyLanguageChange?.(value);
      textareaRef.current?.focus();
    }, [onReplyLanguageChange, textareaRef]);

    const doSend = useCallback(() => {
      const content = inputRef.current.trim();
      // 文本为空但父组件已排队附件或引用（canSendEmpty）时允许发送。
      // 与 ChatComposer 中发送按钮自身的启用逻辑（`canSend`）一致。
      if (!content && !canSendEmpty) return;
      if (onSend(content) === false) return;
      setInputBoth("");
      onInputChange("");
      setShowAtPopup(false);
      setShowSlashPopup(false);
      setShowLanguagePopup(false);
    }, [canSendEmpty, onSend, setInputBoth, onInputChange]);

    const clearTrailingMention = useCallback(() => {
      const next = stripTrailingAtMention(inputRef.current);
      setInputBoth(next);
      onInputChange(next);
    }, [setInputBoth, onInputChange]);

    const handleSelectAgentMention = useCallback(
      (name: string) => {
        clearTrailingMention();
        setShowAtPopup(false);
        setAtQuery("");
        onSelectAgent?.(name);
      },
      [clearTrailingMention, onSelectAgent],
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        // 第一个字符之前的退格会伸进前导令牌：
        // 第一次标记最后一个令牌，再一次移除它，
        // 这样长按退格清空草稿时不会把技能一起带走。
        if (lead.length && !isComposingRef.current) {
          const target = e.currentTarget;
          if (e.key === "Backspace" && target.selectionStart === 0 && target.selectionEnd === 0) {
            e.preventDefault();
            if (!e.repeat && armed) {
              lead[lead.length - 1].onRemove();
              setArmed(false);
            } else if (!e.repeat) setArmed(true);
            return;
          }
          if (armed && e.key !== "Shift") setArmed(false);
        }
        if (showLanguagePopup && !isComposingRef.current) {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActiveLanguageIndex((index) =>
              (index + (e.key === "ArrowDown" ? 1 : -1) + languageChoices.length) % languageChoices.length,
            );
            return;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            handleSelectReplyLanguage(languageChoices[activeLanguageIndex]?.value ?? "");
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setShowLanguagePopup(false);
            return;
          }
        }
        if (showSlashPopup && !isComposingRef.current) {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActiveSlashIndex((index) =>
              (index + (e.key === "ArrowDown" ? 1 : -1) + slashCommands.length) % slashCommands.length,
            );
            return;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            const command = slashCommands[activeSlashIndex];
            if (command) handleSelectSlashCommand(command);
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setShowSlashPopup(false);
            return;
          }
        }
        // 智能体提及弹层打开时，Enter/Tab 确认第一个匹配项。
        if (
          showAtPopup &&
          agentMentionMode &&
          filteredAgents.length > 0 &&
          !isComposingRef.current &&
          (e.key === "Enter" || e.key === "Tab")
        ) {
          e.preventDefault();
          handleSelectAgentMention(filteredAgents[0].name);
          return;
        }
        // Tab 接受提议的问题——但只在输入框为空时，
        // 这样一旦有草稿，Tab 仍表示"离开此框"。
        if (
          e.key === "Tab" &&
          !e.shiftKey &&
          placeholderCompletion &&
          !inputRef.current.trim()
        ) {
          e.preventDefault();
          setInputBoth(placeholderCompletion);
          onInputChange(placeholderCompletion);
          return;
        }
        if (shouldSubmitOnEnter(e, isComposingRef.current)) {
          e.preventDefault();
          if (!isStreaming) doSend();
        } else if (e.key === "Escape") {
          setShowAtPopup(false);
          setShowSlashPopup(false);
          setShowLanguagePopup(false);
        }
      },
      [
        doSend,
        isStreaming,
        showSlashPopup,
        slashCommands,
        activeSlashIndex,
        handleSelectSlashCommand,
        showLanguagePopup,
        languageChoices,
        activeLanguageIndex,
        handleSelectReplyLanguage,
        showAtPopup,
        agentMentionMode,
        filteredAgents,
        handleSelectAgentMention,
        isComposingRef,
        onInputChange,
        placeholderCompletion,
        setInputBoth,
        lead,
        armed,
      ],
    );

    const handleSelectSpaceItem = useCallback(
      (
        key:
          | "attach"
          | "knowledge"
          | "chat_history"
          | "my_agents"
          | "books"
          | "reading"
          | "notebooks"
          | "question_bank"
          | "persona"
          | "memory",
      ) => {
        clearTrailingMention();
        setShowAtPopup(false);
        if (key === "attach") onSelectAttach();
        else if (key === "knowledge") onSelectKnowledge?.();
        else if (key === "chat_history") onSelectHistoryPicker();
        else if (key === "my_agents") onSelectAgentsPicker?.();
        else if (key === "books") onSelectBookPicker();
        else if (key === "reading") onSelectReadingPicker?.();
        else if (key === "notebooks") onSelectNotebookPicker();
        else if (key === "question_bank") onSelectQuestionBankPicker();
        else if (key === "persona") onSelectPersonaPicker();
        else if (key === "memory") onSelectMemoryPicker();
      },
      [
        clearTrailingMention,
        onSelectAttach,
        onSelectKnowledge,
        onSelectHistoryPicker,
        onSelectAgentsPicker,
        onSelectBookPicker,
        onSelectReadingPicker,
        onSelectNotebookPicker,
        onSelectQuestionBankPicker,
        onSelectPersonaPicker,
        onSelectMemoryPicker,
      ],
    );

    // 在点击外部时关闭 @/斜杠弹层。没有它，点击弹层或文本域之外的
    // 任何地方都会让菜单无限期悬浮。绑定在 mousedown 上，
    // 让关闭先于兄弟按钮（如 Tools 菜单）上的合成 click 触发，
    // 避免后者重新打开别的东西。
    const popupRef = useRef<HTMLDivElement>(null);
    const slashPopupRef = useRef<HTMLDivElement>(null);
    const languagePopupRef = useRef<HTMLDivElement>(null);
    const languageListRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
      if (!showLanguagePopup) return;
      const option = languageListRef.current?.children[activeLanguageIndex];
      if (option && "scrollIntoView" in option) {
        option.scrollIntoView({ block: "nearest" });
      }
    }, [showLanguagePopup, activeLanguageIndex]);
    useEffect(() => {
      if (!showAtPopup && !showSlashPopup && !showLanguagePopup) return;
      const handler = (e: MouseEvent) => {
        const target = e.target as Node | null;
        if (!target) return;
        if (popupRef.current?.contains(target)) return;
        if (slashPopupRef.current?.contains(target)) return;
        if (languagePopupRef.current?.contains(target)) return;
        if (textareaRef.current?.contains(target)) return;
        setShowAtPopup(false);
        setShowSlashPopup(false);
        setShowLanguagePopup(false);
      };
      document.addEventListener("mousedown", handler);
      return () => document.removeEventListener("mousedown", handler);
    }, [showAtPopup, showSlashPopup, showLanguagePopup, textareaRef]);

    const basePlaceholder =
      placeholder ??
      (isVisualizeMode
        ? t(
            "Describe the chart, diagram, or animation you want to visualize...",
          )
        : t("How can I help you today?"));
    // Tab 提示曾是文本域下方独立的小胶囊——随着提议出现/消失而
    // 显示和隐藏的独立块，推挤输入框的高度。现在改为覆盖在
    // （如今为空的）原生占位符之上：同样次要色调、同一行，
    // 不占用自己的布局。用两个 span 而非一个拼接字符串——
    // 若提示长到占满整行，会把文本域挤到第二行并静默裁掉
    // 说明如何接受的那段文字；改为让提示 span 以省略号截断，
    // 而"→ Tab to complete"保持固定且完整可见。
    const showHintOverlay = Boolean(placeholderCompletion) && !input.trim();

    return (
      <div className="px-4 pt-3.5 pb-2">
        {showAtPopup && agentMentionMode && (
          <div
            ref={popupRef}
            className="absolute bottom-full left-0 z-[70] mb-2"
          >
            <div
              role="listbox"
              aria-label={t("Talk to an agent")}
              className="w-[300px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover)] py-1 shadow-lg backdrop-blur-md"
            >
              <div className="px-3 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-[var(--muted-foreground)]">
                {t("Talk to an agent")}
              </div>
              {filteredAgents.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-[var(--muted-foreground)]">
                  {connectedAgents.length === 0
                    ? t("No connected agents — connect one in My Agents.")
                    : t("No matching agent")}
                </div>
              ) : (
                <div className="max-h-[260px] overflow-y-auto">
                  {filteredAgents.map((agent) => {
                    const Glyph = agentGlyph(agent.kind) ?? Bot;
                    const active = selectedAgent === agent.name;
                    return (
                      <button
                        key={agent.name}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => handleSelectAgentMention(agent.name)}
                        className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors active:bg-[var(--muted)]/70 ${
                          active
                            ? "bg-[var(--primary)]/[0.06]"
                            : "hover:bg-[var(--muted)]/45"
                        }`}
                      >
                        <Glyph size={15} className="shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--foreground)]">
                          {agent.name}
                        </span>
                        {active && (
                          <Check
                            size={14}
                            strokeWidth={2}
                            className="shrink-0 text-[var(--primary)]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        {showAtPopup && !agentMentionMode && (
          <div
            ref={popupRef}
            className="absolute bottom-full left-0 z-[70] mb-2"
          >
            <ChatSpaceMenu
              variant="mention"
              selectedCounts={selectedCounts}
              knowledgeAvailable={knowledgeAvailable}
              personaAvailable={personaAvailable}
              agentsAvailable={agentsAvailable}
              readingAvailable={Boolean(onSelectReadingPicker)}
              onSelectItem={handleSelectSpaceItem}
            />
          </div>
        )}
        {showSlashPopup && (
          <div
            ref={slashPopupRef}
            className="absolute bottom-full left-0 z-[70] mb-2"
          >
            <div
              id={slashListId}
              role="listbox"
              aria-label={t("Commands")}
              className="w-[300px] rounded-xl border border-[var(--border)] bg-[var(--popover)] py-1.5 shadow-lg backdrop-blur-md"
            >
              {slashCommands.map((command, index) => {
                const Icon = command === "persona" ? UserRound : Languages;
                return (
                  <button
                    key={command}
                    id={`${slashListId}-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={index === activeSlashIndex}
                    onMouseEnter={() => setActiveSlashIndex(index)}
                    onClick={() => handleSelectSlashCommand(command)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12.5px] transition-colors ${
                      index === activeSlashIndex
                        ? "bg-[var(--muted)]/60"
                        : "hover:bg-[var(--muted)]/45"
                    }`}
                  >
                    <Icon
                      size={14}
                      strokeWidth={1.7}
                      className="shrink-0 text-[var(--muted-foreground)]"
                    />
                    {/* 命令语法记号不得本地化。 */}
                    <span className="font-medium text-[var(--foreground)]">
                      {command === "persona" ? "/persona" : "/language"}
                    </span>
                    <span className="min-w-0 truncate text-[var(--muted-foreground)]">
                      {command === "persona"
                        ? t("Switch the persona for this chat session")
                        : t("Switch the reply language for this chat session")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {showLanguagePopup && (
          <div
            ref={languagePopupRef}
            className={`absolute left-0 z-[70] ${
              languagePickerBelow ? "top-full mt-2" : "bottom-full mb-2"
            }`}
          >
            <div
              id={languageListId}
              role="listbox"
              aria-label={t("Reply language")}
              className="w-[300px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover)] py-1.5 shadow-lg backdrop-blur-md"
            >
              <div className="px-3 pb-1 pt-1 text-[11px] font-medium uppercase tracking-[0.05em] text-[var(--muted-foreground)]">
                {t("Reply language")}
              </div>
              <div ref={languageListRef} className="max-h-[280px] overflow-y-auto">
                {languageChoices.map((choice, index) => {
                  const selected = choice.value === (replyLanguageOverride ?? "");
                  return (
                    <button
                      key={choice.value}
                      id={`${languageListId}-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveLanguageIndex(index)}
                      onClick={() => handleSelectReplyLanguage(choice.value)}
                      className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[12.5px] transition-colors ${
                        index === activeLanguageIndex
                          ? "bg-[var(--muted)]/60"
                          : "hover:bg-[var(--muted)]/45"
                      } ${index === 1 ? "border-t border-[var(--border)]" : ""}`}
                    >
                      <span className="min-w-0 flex-1 truncate text-[var(--foreground)]">
                        {choice.label}
                      </span>
                      {selected && <Check size={14} strokeWidth={2} className="shrink-0 text-[var(--primary)]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        <div className="relative">
          <textarea
            ref={textareaRef}
            // 每条消息跟随所输入内容的方向，阿拉伯语与希伯来语行
            // 无需设置即从右侧开始。
            dir="auto"
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
            onClick={handleTextareaClick}
            onBlur={() => setArmed(false)}
            onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
            onPaste={onPaste}
            rows={1}
            // 输入上限 32k 字符。更大的粘贴（如用 Cmd+V 倾倒整本教材）
            // 会迫使每次按键都触发布局重排并锁死页面；
            // 该上限是防御性护栏，不是真正的产品限制。
            // 撞到上限的用户应当使用附件路径，而不是输入框正文。
            maxLength={32000}
            suppressHydrationWarning
            placeholder={placeholderCompletion ? "" : basePlaceholder}
            aria-haspopup={showSlashPopup || showLanguagePopup ? "listbox" : undefined}
            aria-controls={showSlashPopup ? slashListId : showLanguagePopup ? languageListId : undefined}
            aria-activedescendant={showSlashPopup
              ? `${slashListId}-option-${activeSlashIndex}`
              : showLanguagePopup
                ? `${languageListId}-option-${activeLanguageIndex}`
                : undefined}
            // 下方的覆盖层在视觉上取代原生占位符
            // （让长提示可以截断而不是换行），但空占位符会让字段
            // 没有可访问名称——这里恢复一个与屏幕内容一致的名称。
            aria-label={
              placeholderCompletion
                ? `${placeholderCompletion} — ${t("Tab to complete")}`
                : undefined
            }
            className="w-full resize-none overflow-hidden bg-transparent text-[16px] leading-relaxed text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)]"
            style={{
              textIndent: indent || undefined,
              transition: "height 0.15s ease-out, text-indent 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          />
          {showHintOverlay ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-start gap-1 overflow-hidden text-[16px] leading-relaxed text-[var(--muted-foreground)]"
              style={{ paddingLeft: indent || undefined }}
            >
              <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
                {placeholderCompletion}
              </span>
              <span className="shrink-0 whitespace-nowrap">
                → {t("Tab to complete")}
              </span>
            </div>
          ) : null}
          {lead.length > 0 && (
            <ComposerLead tokens={lead} armed={armed} hidden={scrolled} onWidth={setLeadWidth} />
          )}
        </div>
      </div>
    );
  }),
);
