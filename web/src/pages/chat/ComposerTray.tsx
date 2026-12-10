/** Composer 工具托盘(DT ComposerTray 对应物,Lore 命名):模式 / 模型 /
 *  技能 / 链接器 / 资源五个菜单。模式接后端 agent kind(chat/research 真跑);
 *  模型显示 meta 返回的当前模型;技能 = 知识检索开关(真实影响请求);
 *  链接器暂无后端实现,如实空态;资源 = 文档多选,选中后检索限定范围。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  Brain,
  Check,
  ChevronsUpDown,
  Cpu,
  Plug,
  Wrench,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { listDocuments } from "../knowledge/api";
import type { ChatMeta, DocumentInfo } from "../../contracts";

export type AgentKind = "chat" | "research";

const trayBtn =
  "inline-flex h-7 max-w-[180px] items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground";

function TrayLabel({
  icon: Icon,
  label,
  badge,
  active,
}: {
  icon: typeof Cpu;
  label: string;
  badge?: string;
  active?: boolean;
}) {
  return (
    <>
      <Icon size={14} strokeWidth={1.7} className={active ? "text-primary" : ""} />
      <span className="truncate">{label}</span>
      {badge ? (
        <span className="shrink-0 rounded-full bg-primary/10 px-1.5 text-[10px] font-medium tabular-nums text-primary">
          {badge}
        </span>
      ) : null}
    </>
  );
}

export default function ComposerTray({
  workspaceId,
  agentMode,
  onAgentMode,
  useRag,
  onUseRag,
  selectedDocIds,
  onSelectedDocIds,
  meta,
}: {
  workspaceId: string;
  agentMode: AgentKind;
  onAgentMode: (mode: AgentKind) => void;
  useRag: boolean;
  onUseRag: (value: boolean) => void;
  selectedDocIds: string[];
  onSelectedDocIds: (ids: string[]) => void;
  meta: ChatMeta | null;
}) {
  const { t } = useTranslation();
  const [docs, setDocs] = useState<DocumentInfo[] | null>(null);

  useEffect(() => {
    let alive = true;
    listDocuments(workspaceId)
      .then((items) => {
        if (alive) setDocs(items);
      })
      .catch(() => {
        if (alive) setDocs([]);
      });
    return () => {
      alive = false;
    };
  }, [workspaceId]);

  const modeLabel =
    agentMode === "research" ? t("chat.mode_research") : t("chat.mode_chat");

  const toggleDoc = (id: string) => {
    onSelectedDocIds(
      selectedDocIds.includes(id)
        ? selectedDocIds.filter((row) => row !== id)
        : [...selectedDocIds, id],
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-0.5">
      {/* 模式菜单:标准对话 / 深度研究(对应后端 agent kind) */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-haspopup="menu" className={trayBtn}>
            <TrayLabel icon={Brain} label={modeLabel} active={agentMode !== "chat"} />
            <ChevronsUpDown size={11} className="opacity-50" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel className="text-[11px] text-muted-foreground">
            {t("chat.tray_mode")}
          </DropdownMenuLabel>
          <DropdownMenuItem
            aria-checked={agentMode === "chat"}
            onClick={() => onAgentMode("chat")}
          >
            <span className="flex w-full items-center gap-2">
              {t("chat.mode_chat")}
              {agentMode === "chat" && <Check size={13} className="ml-auto text-primary" />}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            aria-checked={agentMode === "research"}
            onClick={() => onAgentMode("research")}
          >
            <span className="flex w-full flex-col gap-0.5">
              <span className="flex items-center gap-2">
                {t("chat.mode_research")}
                {agentMode === "research" && <Check size={13} className="ml-auto text-primary" />}
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {t("chat.mode_research_desc")}
              </span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 模型菜单:显示当前模型(单 provider,只读) */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-haspopup="menu" className={trayBtn}>
            <TrayLabel icon={Cpu} label={meta?.model ?? t("chat.tray_model")} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel className="text-[11px] text-muted-foreground">
            {t("chat.tray_model")}
          </DropdownMenuLabel>
          <DropdownMenuItem disabled>
            <span className="flex w-full flex-col gap-0.5">
              <span className="font-medium">{meta?.model ?? "—"}</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {t("chat.tray_model_hint")}
              </span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 技能菜单:知识检索开关 = 真实请求开关;其余技能后端未实现,如实空态 */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-haspopup="menu" className={trayBtn}>
            <TrayLabel icon={Wrench} label={t("chat.tray_skills")} active={useRag} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel className="text-[11px] text-muted-foreground">
            {t("chat.tray_skills")}
          </DropdownMenuLabel>
          <DropdownMenuItem onSelect={(e) => e.preventDefault()} onClick={() => onUseRag(!useRag)}>
            <span className="flex w-full items-center gap-2">
              {t("chat.tray_skill_rag")}
              {useRag && <Check size={13} className="ml-auto text-primary" />}
            </span>
          </DropdownMenuItem>
          <div className="px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
            {t("chat.tray_skills_empty")}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 链接器菜单:MCP/外部集成暂无后端实现,如实空态 */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-haspopup="menu" className={trayBtn}>
            <TrayLabel icon={Plug} label={t("chat.tray_connectors")} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel className="text-[11px] text-muted-foreground">
            {t("chat.tray_connectors")}
          </DropdownMenuLabel>
          <div className="px-2 py-2 text-[11px] leading-4 text-muted-foreground">
            {t("chat.tray_connectors_empty")}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 资源选择器:多选文档限定检索范围;选中时自动开启知识检索 */}
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" aria-haspopup="dialog" className={trayBtn}>
            <TrayLabel
              icon={BookOpen}
              label={t("chat.tray_resources")}
              badge={selectedDocIds.length > 0 ? String(selectedDocIds.length) : undefined}
              active={selectedDocIds.length > 0}
            />
            {selectedDocIds.length > 0 ? (
              <ChevronsUpDown size={11} className="opacity-50" />
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-2">
          <div className="flex items-center justify-between px-1.5 pb-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("chat.tray_resources")}
            </span>
            {selectedDocIds.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectedDocIds([])}
                className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
              >
                <X size={11} /> {t("chat.tray_resources_clear")}
              </button>
            )}
          </div>
          {docs === null ? (
            <p className="px-1.5 py-2 text-xs text-muted-foreground">{t("practice.loading")}</p>
          ) : docs.length === 0 ? (
            <p className="px-1.5 py-2 text-xs leading-5 text-muted-foreground">
              {t("chat.tray_resources_empty")}
            </p>
          ) : (
            <div className="max-h-60 overflow-y-auto">
              {docs.map((doc) => (
                <label
                  key={doc.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 text-[13px] transition-colors hover:bg-muted/55"
                >
                  <input
                    type="checkbox"
                    checked={selectedDocIds.includes(doc.id)}
                    onChange={() => toggleDoc(doc.id)}
                    className="accent-primary"
                  />
                  <span className="min-w-0 flex-1 truncate">{doc.filename}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {doc.chunk_count}
                  </span>
                </label>
              ))}
            </div>
          )}
          <p className="border-t px-1.5 pt-1.5 mt-1 text-[10px] leading-4 text-muted-foreground">
            {t("chat.tray_resources_hint")}
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}
