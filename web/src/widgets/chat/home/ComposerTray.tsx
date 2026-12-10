import Link from "@/router/link";
import { m, type MotionStyle } from "framer-motion";
import { createElement, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, PencilRuler, Plug, Plus, Shapes, UserRound, Wand2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/core/ui/Tooltip";
import { SPACE_MCP_SURFACE, loadMcpSurface } from "@/widgets/mcp/surface";
import { mcpRowStatus, type McpServerStatus, type McpStoreState } from "@/utils/mcp-api";
import type { ComposerResourceCatalog } from "@/hooks/useComposerResources";
import type { ResourceSelection } from "@/modules/chat/ChatStateAdapter";
import type { WorkspaceResourceOption } from "@/utils/workspaces-api";
import type { CapabilityDef } from "@/modules/capabilities/presentation";
import { useCapabilityLabel } from "@/modules/ui-layout/tokens";
import {
  TrayFoot,
  TrayList,
  TrayMenu,
  TrayOption,
  TrayReuse,
  TraySearch,
  type TrayPlacement,
} from "./ComposerTrayMenu";
import AnswerModeMenu, { PartnerLinkMenu, type AnswerModeProps, type PartnerLinkProps } from "./AnswerModeMenu";
import { ConnectorHubIcon, SkillDeckIcon, modeIcon } from "./ComposerIcons";
import type { ComposerControls } from "@/utils/page-customization";
import { useTrayFold } from "./ComposerTrayFold";
import { CREATE_KINDS, CREATION_KIND_ORDER, type CreationKind } from "@/utils/creations";

const STATUS_DOT: Record<McpServerStatus, string> = {
  connected: "bg-emerald-500",
  connecting: "bg-amber-400",
  error: "bg-red-500",
  needs_auth: "bg-amber-400",
  disabled: "bg-[var(--border)]",
};

const STATUS_LABEL: Record<McpServerStatus, string> = {
  connected: "Connected",
  connecting: "Connecting",
  error: "Error",
  needs_auth: "Needs authorization",
  disabled: "Disabled",
};

/** 长列表配搜索框；短列表直接扫视更快。 */
const SEARCH_FROM = 7;

interface Connector {
  option: WorkspaceResourceOption;
  status: McpServerStatus;
  tools: number;
  error: string;
}

/** 各目录服务器的实时状态，从账户的 MCP 存储读取。 */
function useConnectors(options: WorkspaceResourceOption[]): Connector[] {
  const [state, setState] = useState<McpStoreState | null>(null);
  useEffect(() => {
    let alive = true;
    void loadMcpSurface(SPACE_MCP_SURFACE)
      .then((next) => {
        if (alive) setState(next);
      })
      // 没有存储时托盘仍列出服务器，只是没有状态。
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(
    () =>
      options.map((option) => {
        const [origin, ...rest] = option.id.split(":");
        const name = rest.join(":") || option.name;
        const rows = origin === "deployment" ? state?.user?.deployment.status : state?.status;
        const row = rows?.find((entry) => entry.name === name);
        const config = origin === "account" ? state?.servers[name] : undefined;
        const status: McpServerStatus =
          option.available === false
            ? "disabled"
            : config
              ? mcpRowStatus(config, row)
              : (row?.status ?? "connecting");
        return { option, status, tools: row?.tools.length ?? 0, error: row?.error ?? "" };
      }),
    [options, state],
  );
}

export interface TrayResources {
  catalog: ComposerResourceCatalog;
  selection: ResourceSelection;
  onChange: (selection: ResourceSelection) => void;
}

/** 本轮的模式；`""` 表示普通对话，即没有模式。 */
export interface TrayMode {
  capabilities: CapabilityDef[];
  value: string;
  onChange: (value: string) => void;
}

/** 创建模式：本对话正在创作的作品类型（如有）。 */
export interface TrayCreate {
  value: string | null;
  onChange: (value: CreationKind | null) => void;
}

/**
 * 输入框下方的图层：Dito 本轮如何工作、本对话能触及什么、由谁回答。
 *
 * 模式排在最前。不选即普通对话，因此控件先以文字自述，
 * 选中后折叠为两个图标——自己的和模式的——同时模式也会写入消息开头。
 * 技能与连接器从一开始就以图标静置；指向时各自展开。
 *
 * 技能与连接器都只做收窄，从不授予：每个列表的第一行是
 * "此工作区允许的一切"，挑选若干会把对话限定在这些之内。
 * 所选内容显示在消息本身的开头，因此托盘只需说明数量。
 * 远端是关于人的，不是工具：Lore 与谁协作（伙伴），
 * 以及究竟由谁回答。
 *
 * 下边缘中点的握把可将其折叠到输入框后方，拖动或点击皆可，
 * 直到只露出那条边缘。
 */
export function ComposerTray({
  controls,
  placement,
  mode,
  resources,
  create,
  partners,
  answer,
  end,
}: {
  /** 列表朝页面的自由空间打开：主屏幕向下，会话中向上。 */
  placement: TrayPlacement;
  controls?: ComposerControls;
  mode?: TrayMode;
  resources?: TrayResources;
  create?: TrayCreate;
  partners?: PartnerLinkProps;
  answer?: AnswerModeProps;
  /** 界面自有的远端控件，"谁来回答"所在之处。 */
  end?: ReactNode;
}) {
  const { t } = useTranslation();
  const rowId = useId();
  const fold = useTrayFold(Boolean(answer?.open));
  const gripLabel = fold.away ? t("Expand") : t("Collapse");
  return (
    <m.div
      className="dt-composer-tray"
      data-placement={placement}
      data-folded={fold.away || undefined}
      data-dragging={fold.dragging || undefined}
      style={{ "--dt-tray-reveal": fold.reveal } as MotionStyle}
      {...fold.sheet}
    >
      <Tooltip
        label={gripLabel}
        side={placement === "up" ? "top" : "bottom"}
        suppressed={fold.dragging}
        className="dt-tray-grip-anchor"
      >
        <button
          type="button"
          className="dt-tray-grip"
          aria-label={gripLabel}
          aria-expanded={!fold.away}
          aria-controls={rowId}
          onKeyDown={fold.onGripKeyDown}
        />
      </Tooltip>
      <div id={rowId} className="dt-tray-bar" inert={fold.away}>
        {mode && <ModeMenu {...mode} placement={placement} />}
        {resources && controls?.skills !== false && <SkillsMenu {...resources} placement={placement} />}
        {resources && controls?.mcp !== false && <ConnectorsMenu {...resources} placement={placement} />}
        {create && controls?.create !== false && <CreateMenu {...create} placement={placement} />}
        {partners?.agents?.options.length ? controls?.partners !== false && <PartnerLinkMenu {...partners} placement={placement} /> : null}
        {answer && controls?.preferences !== false && <AnswerModeMenu {...answer} placement={placement} />}
        {end}
      </div>
    </m.div>
  );
}

function ModeMenu({ capabilities, value, onChange, placement }: TrayMode & { placement: TrayPlacement }) {
  const { t } = useTranslation();
  const capabilityLabel = useCapabilityLabel();
  const modes = capabilities.filter((cap) => cap.value !== "" && !cap.legacy);
  const chosen = modes.find((cap) => cap.value === value);
  const ChosenIcon = chosen && modeIcon(chosen);
  const row = (cap: CapabilityDef, close: () => void) => {
    const selected = cap.value === chosen?.value;
    const Icon = modeIcon(cap);
    return (
      <TrayOption
        key={cap.value}
        selected={selected}
        // 再次选择当前模式即回到普通对话。
        onSelect={() => {
          onChange(selected ? "" : cap.value);
          close();
        }}
        leading={<Icon size={22} strokeWidth={1.5} />}
        title={capabilityLabel(cap)}
        meta={t(cap.description)}
      />
    );
  };
  return (
    <TrayMenu
      icon={<Shapes size={14} strokeWidth={1.7} className="shrink-0" />}
      label={t("Mode")}
      value={chosen ? capabilityLabel(chosen) : undefined}
      valueIcon={ChosenIcon && createElement(ChosenIcon, { size: 15, strokeWidth: 1.7, className: "shrink-0" })}
      active={Boolean(chosen)}
      fold={Boolean(chosen)}
      placement={placement}
    >
      {(close) => (
        <TrayList label={t("Mode")} bare>{modes.map((cap) => row(cap, close))}</TrayList>
      )}
    </TrayMenu>
  );
}

function SkillsMenu({ catalog, selection, onChange, placement }: TrayResources & { placement: TrayPlacement }) {
  const { t } = useTranslation();
  const count = selection.skills.length;
  return (
    <TrayMenu
      icon={<Wand2 size={14} strokeWidth={1.7} className="shrink-0" />}
      label={t("Skills")}
      value={count ? t("composer.tray.referenced", { count }) : t("composer.tray.allSkills")}
      active={count > 0}
      fold
      placement={placement}
    >
      {(close) => (
        <SkillList
          options={catalog.skills}
          selected={selection.skills}
          onChange={(skills) => onChange({ ...selection, skills })}
          onNavigate={close}
        />
      )}
    </TrayMenu>
  );
}

function SkillList({
  options,
  selected,
  onChange,
  onNavigate,
}: {
  options: WorkspaceResourceOption[];
  selected: string[];
  onChange: (skills: string[]) => void;
  onNavigate: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const rows = options.filter((option) =>
    `${option.name} ${option.description ?? ""}`.toLocaleLowerCase().includes(needle),
  );
  return (
    <>
      {options.length >= SEARCH_FROM && (
        <TraySearch value={query} onChange={setQuery} placeholder={t("composer.tray.searchSkills")} />
      )}
      <TrayList label={t("Skills")} multi>
        {!needle && (
          <TrayOption
            selected={!selected.length}
            onSelect={() => onChange([])}
            leading={<SkillDeckIcon size={16} strokeWidth={1.6} />}
            title={t("composer.tray.allSkills")}
            meta={t("composer.tray.allSkillsHint")}
          />
        )}
        {rows.map((option) => {
          const checked = selected.includes(option.id);
          return (
            <TrayOption
              key={option.id}
              selected={checked}
              onSelect={() =>
                onChange(checked ? selected.filter((id) => id !== option.id) : [...selected, option.id])
              }
              leading={<Wand2 size={14} strokeWidth={1.7} />}
              title={option.name}
              meta={option.description}
            />
          );
        })}
        {!rows.length && (
          <p className="dt-tray-empty">{t(options.length ? "navigation.noResults" : "composer.tray.noSkills")}</p>
        )}
      </TrayList>
      <TrayFoot>
        <TrayReuse kinds={["skills"]} />
        <Link href="/space/skills" prefetch={false} onClick={onNavigate}>
          {t("composer.tray.manageSkills")}
          <ArrowUpRight size={13} strokeWidth={1.9} />
        </Link>
      </TrayFoot>
    </>
  );
}

function ConnectorsMenu({ catalog, selection, onChange, placement }: TrayResources & { placement: TrayPlacement }) {
  const { t } = useTranslation();
  const connectors = useConnectors(catalog.mcp);
  const count = selection.mcp.length;
  return (
    <TrayMenu
      icon={<Plug size={14} strokeWidth={1.7} className="shrink-0" />}
      label={t("composer.tray.connectors")}
      // 按 Skills 的方式表述；各服务器状态由圆点负责。
      value={count ? t("composer.tray.referenced", { count }) : t("composer.tray.allConnectors")}
      active={count > 0}
      dots={
        connectors.length > 0 && (
          <span aria-hidden className="dt-tray-dots">
            {connectors.slice(0, 4).map((item) => (
              <span key={item.option.id} className={`dt-tray-status ${STATUS_DOT[item.status]}`} />
            ))}
          </span>
        )
      }
      fold
      placement={placement}
    >
      {(close) => (
        <>
          <TrayList label={t("composer.tray.connectors")} multi>
            {connectors.length > 0 && (
              <TrayOption
                selected={!count}
                onSelect={() => onChange({ ...selection, mcp: [] })}
                leading={<ConnectorHubIcon size={16} strokeWidth={1.6} />}
                title={t("composer.tray.allConnectors")}
                meta={t("composer.tray.allConnectorsHint")}
              />
            )}
            {connectors.map((item) => {
              const checked = selection.mcp.includes(item.option.id);
              return (
                <TrayOption
                  key={item.option.id}
                  selected={checked}
                  disabled={item.status === "disabled"}
                  onSelect={() =>
                    onChange({
                      ...selection,
                      mcp: checked
                        ? selection.mcp.filter((id) => id !== item.option.id)
                        : [...selection.mcp, item.option.id],
                    })
                  }
                  leading={
                    <>
                      <Plug size={14} strokeWidth={1.7} />
                      <span className={`dt-tray-lead-status ${STATUS_DOT[item.status]}`} />
                    </>
                  }
                  title={item.option.name}
                  meta={
                    item.status === "connected"
                      ? t("composer.tray.tools", { count: item.tools })
                      : item.status === "error" && item.error
                        ? item.error
                        : t(STATUS_LABEL[item.status])
                  }
                />
              );
            })}
            {!connectors.length && <p className="dt-tray-empty">{t("composer.tray.noConnectors")}</p>}
          </TrayList>
          <TrayFoot>
            <TrayReuse kinds={["mcp"]} />
            <Link href="/space/mcp" prefetch={false} onClick={close}>
              <Plus size={13} strokeWidth={1.9} />
              {t("composer.tray.addConnector")}
            </Link>
          </TrayFoot>
        </>
      )}
    </TrayMenu>
  );
}

/**
 * 创建模式：选择 Skill 或 Persona 会放入一枚前导标签
 * （"create skill" / "create persona"），把之后每一轮都变成创作该作品
 * ——见 `ComposerLead` 和 `ChatComposer` 的 `createToken`。
 * 再次选择已选中的类型会清除它，与 `ModeMenu` 使用相同的切换逻辑。
 */
function CreateMenu({ value, onChange, placement }: TrayCreate & { placement: TrayPlacement }) {
  const { t } = useTranslation();
  const chosen = value && value in CREATE_KINDS ? (value as CreationKind) : null;
  const ChosenIcon = chosen && CREATE_KINDS[chosen].icon;
  return (
    <TrayMenu
      icon={<PencilRuler size={14} strokeWidth={1.7} className="shrink-0" />}
      label={t("Create")}
      value={chosen ? t(CREATE_KINDS[chosen].labelKey) : undefined}
      valueIcon={ChosenIcon && <ChosenIcon size={15} strokeWidth={1.7} className="shrink-0" />}
      active={Boolean(chosen)}
      fold
      placement={placement}
    >
      {(close) => (
        <TrayList label={t("Create")} bare>
          {CREATION_KIND_ORDER.map((kind) => {
            const def = CREATE_KINDS[kind];
            const Icon = def.icon;
            const selected = kind === chosen;
            return (
              <TrayOption
                key={kind}
                selected={selected}
                onSelect={() => {
                  onChange(selected ? null : kind);
                  close();
                }}
                leading={<Icon size={22} strokeWidth={1.5} />}
                title={t(def.labelKey)}
                meta={t(def.hintKey)}
              />
            );
          })}
        </TrayList>
      )}
    </TrayMenu>
  );
}
