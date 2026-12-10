import Link from "@/router/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Bot, MessageCircle, Minus, Plus, UserRound, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { agentGlyph, agentKindLabel } from "@/widgets/agents/agent-icons";
import PartnerAvatar from "@/widgets/partners/PartnerAvatar";
import { listPersonas, type PersonaInfo } from "@/utils/personas-api";
import type { PartnerInfo } from "@/utils/partners-api";
import type { PartnerGroup } from "@/utils/partner-groups-api";
import type { ResourceKind } from "@/utils/resource-reuse";
import {
  TrayFoot,
  TrayList,
  TrayMenu,
  TrayOption,
  TrayReuse,
  TraySearch,
  TraySection,
  type TrayPlacement,
} from "./ComposerTrayMenu";
import { PlainVoiceIcon } from "./ComposerIcons";

const BUDGET_MIN = 1;
const BUDGET_MAX = 12;
const SEARCH_FROM = 9;

type Agent = { name: string; kind?: string };

interface Choice<T> {
  options: T[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  loading?: boolean;
  error?: boolean;
}

/** 一轮对话可以交给的所有对象：`partner:<id>` 或 `subagent:<name>`。 */
export interface Answerers {
  value: string | null;
  onChange: (value: string | null) => void;
  partners: PartnerInfo[];
  agents: Agent[];
  loading?: boolean;
  error?: boolean;
}

export interface AnswerModeProps {
  /** 本次对话中 Lore 使用的语气；"" 表示其惯常声音。 */
  persona?: { value: string; onChange: (persona: string) => void };
  answerers?: Answerers;
  /** 受控的展开状态，使 `/persona` 可以打开此列表。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface PartnerLinkProps {
  partners?: Choice<PartnerInfo>;
  groups?: Choice<PartnerGroup>;
  agents?: Choice<Agent> & {
    /** 一轮对话中 Lore 通常可询问该智能体的次数上限。 */
    budget?: number | null;
    onBudgetChange?: (budget: number) => void;
  };
}

function PartnerFace({ partner, size }: { partner: PartnerInfo; size: number }) {
  return (
    <PartnerAvatar
      name={partner.name}
      emoji={partner.emoji}
      color={partner.color}
      image={partner.avatar}
      size={size}
      className="shrink-0"
    />
  );
}

function AgentFace({ kind, size }: { kind?: string; size: number }) {
  // 与其他地方一致，将图标存于对象中：glyph 是模块常量，而不是在此处创建的组件。
  const glyph = { Icon: agentGlyph(kind) ?? Bot };
  return <glyph.Icon size={size} className="shrink-0" />;
}

/**
 * 本轮对话如何被回答——输入框托盘的右端。
 *
 * 一个列表承载两个问题：Lore 以什么声音回答，以及究竟由谁回答。
 * 选择伙伴或已连接的智能体意味着把整轮对话交予对方：对方按原文收到消息，
 * 其回复即为答案，其工作成果也会像 Lore 自己的工作一样呈现在会话中。
 * 代 Lore 向它们提问是另一回事，由旁边的伙伴菜单负责。
 */
export default function AnswerModeMenu({
  persona,
  answerers,
  open,
  onOpenChange,
  placement,
}: AnswerModeProps & { placement: TrayPlacement }) {
  const { t } = useTranslation();
  const chosen = answerers?.value ?? "";
  const kind = chosen.slice(0, Math.max(0, chosen.indexOf(":")));
  const id = kind ? chosen.slice(kind.length + 1) : "";
  const partner = kind === "partner" ? answerers?.partners.find((item) => item.partner_id === id) : undefined;
  const agent = kind === "subagent" ? answerers?.agents.find((item) => item.name === id) : undefined;
  // 触发器显示回答者的名字；仅当由 Lore 回答时才显示语气。
  let icon: ReactNode = <UserRound size={14} strokeWidth={1.7} className="shrink-0" />;
  let value = persona?.value || t("Default");
  if (partner || kind === "partner") {
    icon = partner ? <PartnerFace partner={partner} size={16} /> : icon;
    value = partner?.name ?? id;
  } else if (kind === "subagent") {
    icon = <AgentFace kind={agent?.kind} size={14} />;
    value = id;
  }
  return (
    <TrayMenu
      icon={icon}
      label={t("Preferences")}
      value={value}
      active={Boolean(chosen || persona?.value)}
      placement={placement}
      align="end"
      open={onOpenChange ? open : undefined}
      onOpenChange={onOpenChange}
    >
      {(close) => <AnswerList persona={persona} answerers={answerers} close={close} />}
    </TrayMenu>
  );
}

function AnswerList({
  persona,
  answerers,
  close,
}: Pick<AnswerModeProps, "persona" | "answerers"> & { close: () => void }) {
  const { t } = useTranslation();
  const [personas, setPersonas] = useState<PersonaInfo[]>([]);
  const [query, setQuery] = useState("");
  const wantsPersonas = Boolean(persona);
  useEffect(() => {
    if (!wantsPersonas) return;
    let alive = true;
    void listPersonas()
      .then((items) => {
        if (alive) setPersonas(items);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [wantsPersonas]);

  const needle = query.trim().toLocaleLowerCase();
  const matches = (...text: (string | undefined)[]) =>
    !needle || text.join(" ").toLocaleLowerCase().includes(needle);
  const styleRows = personas.filter((item) => matches(item.name, item.description));
  const partnerRows = answerers?.partners.filter((item) => matches(item.name)) ?? [];
  const agentRows = answerers?.agents.filter((item) => matches(item.name)) ?? [];
  const total = personas.length + (answerers?.partners.length ?? 0) + (answerers?.agents.length ?? 0);
  const pick = (value: string | null) => {
    answerers?.onChange(value);
    close();
  };
  const reuse: ResourceKind[] = persona ? ["persona"] : [];

  return (
    <>
      {total >= SEARCH_FROM && (
        <TraySearch value={query} onChange={setQuery} placeholder={t("composer.tray.searchAnswer")} />
      )}
      <TrayList label={t("Preferences")}>
        {persona && (
          <TraySection title={t("Response style")}>
            {matches(t("Default")) && (
              <TrayOption
                selected={!persona.value}
                onSelect={() => {
                  persona.onChange("");
                  close();
                }}
                leading={<PlainVoiceIcon size={16} strokeWidth={1.6} />}
                title={t("Default")}
                meta={t("No persona — the assistant's standard behavior")}
              />
            )}
            {styleRows.map((item) => (
              <TrayOption
                key={item.name}
                selected={persona.value === item.name}
                onSelect={() => {
                  persona.onChange(item.name);
                  close();
                }}
                leading={<UserRound size={14} strokeWidth={1.7} />}
                title={item.name}
                meta={item.description}
              />
            ))}
          </TraySection>
        )}
        {answerers && (
          <TraySection title={t("composer.tray.whoAnswers")} hint={t("composer.tray.whoAnswersHint")}>
            {matches("Lore") && (
              <TrayOption
                selected={!answerers.value}
                onSelect={() => pick(null)}
                leading={<MessageCircle size={14} strokeWidth={1.7} />}
                title={t("composer.tray.lore")}
                meta={t("composer.tray.loreAnswers")}
              />
            )}
            {partnerRows.map((item) => (
              <TrayOption
                key={`partner:${item.partner_id}`}
                selected={answerers.value === `partner:${item.partner_id}`}
                onSelect={() => pick(`partner:${item.partner_id}`)}
                leading={<PartnerFace partner={item} size={24} />}
                title={item.name}
                meta={item.description || undefined}
              />
            ))}
            {agentRows.map((item) => (
              <TrayOption
                key={`subagent:${item.name}`}
                selected={answerers.value === `subagent:${item.name}`}
                onSelect={() => pick(`subagent:${item.name}`)}
                leading={<AgentFace kind={item.kind} size={15} />}
                title={item.name}
                meta={agentKindLabel(item.kind) || undefined}
              />
            ))}
            {answerers.loading && <p className="dt-tray-empty">{t("Loading...")}</p>}
            {answerers.error && !answerers.loading && (
              <p role="alert" className="dt-tray-empty">
                {t("Could not load partners")}
              </p>
            )}
            {!answerers.loading && !needle && !partnerRows.length && !agentRows.length && (
              <p className="dt-tray-empty">{t("composer.tray.noHandOff")}</p>
            )}
          </TraySection>
        )}
        {needle && !styleRows.length && !partnerRows.length && !agentRows.length && (
          <p className="dt-tray-empty">{t("navigation.noResults")}</p>
        )}
      </TrayList>
      <TrayFoot>
        {reuse.length > 0 && <TrayReuse kinds={reuse} />}
        <Link href="/personalization" prefetch={false} onClick={close}>
          {t("navigation.personalization")}
          <ArrowUpRight size={13} strokeWidth={1.9} />
        </Link>
      </TrayFoot>
    </>
  );
}

/**
 * Lore 与伙伴协作——托盘中的伙伴菜单。
 *
 * 这里仍由 Lore 回答：它向某位伙伴提问、召集伙伴小组，
 * 或向已连接的智能体提问，并根据它们的回答撰写回复。
 * 同一时间只执行其中一种，且当整轮对话已完全交予他人时不可用。
 */
export function PartnerLinkMenu({
  partners,
  groups,
  agents,
  placement,
}: PartnerLinkProps & { placement: TrayPlacement }) {
  const { t } = useTranslation();
  const partner = partners?.options.find((item) => item.partner_id === partners.selected);
  const group = groups?.options.find((item) => item.group_id === groups.selected);
  const agent = agents?.options.find((item) => item.name === agents.selected);
  let icon: ReactNode = <Users size={14} strokeWidth={1.7} className="shrink-0" />;
  let value = "";
  if (partners?.selected) {
    icon = partner ? <PartnerFace partner={partner} size={16} /> : icon;
    value = partner?.name ?? partners.selected;
  } else if (groups?.selected) {
    value = group?.name ?? groups.selected;
  } else if (agents?.selected) {
    icon = <AgentFace kind={agent?.kind} size={14} />;
    value = agents.selected;
  }
  return (
    <TrayMenu
      icon={icon}
      label={t("Ask subagent")}
      value={value}
      active={Boolean(value)}
      placement={placement}
      align="end"
    >
      {(close) => <PartnerLinkList partners={partners} groups={groups} agents={agents} close={close} />}
    </TrayMenu>
  );
}

function PartnerLinkList({
  partners,
  groups,
  agents,
  close,
}: PartnerLinkProps & { close: () => void }) {
  const { t } = useTranslation();
  const reuse: ResourceKind[] = [
    ...(agents ? (["agent"] as const) : []),
  ];
  const nothing = !partners?.options.length && !groups?.options.length && !agents?.options.length;
  const loading = Boolean(partners?.loading || groups?.loading);
  const failed = Boolean(partners?.error || groups?.error);
  return (
    <>
      <TrayList label={t("Ask subagent")}>
        {agents && agents.options.length > 0 && (
          <TraySection title={t("Ask subagent")} hint={t("composer.tray.askAgentHint")}>
            {agents.options.map((item) => {
              const chosen = agents.selected === item.name;
              return (
                <div key={item.name}>
                  <TrayOption
                    selected={chosen}
                    onSelect={() => {
                      agents.onSelect(chosen ? null : item.name);
                      // 新选择时保持菜单展开，以便设置其轮次上限。
                      if (chosen || !agents.onBudgetChange) close();
                    }}
                    leading={<AgentFace kind={item.kind} size={15} />}
                    title={item.name}
                    meta={agentKindLabel(item.kind) || undefined}
                  />
                  {chosen && agents.onBudgetChange && (
                    <Budget value={agents.budget ?? null} onChange={agents.onBudgetChange} />
                  )}
                </div>
              );
            })}
          </TraySection>
        )}
        {loading && <p className="dt-tray-empty">{t("Loading...")}</p>}
        {failed && !loading && (
          <p role="alert" className="dt-tray-empty">
            {t("Could not load partners")}
          </p>
        )}
        {nothing && !loading && !failed && <p className="dt-tray-empty">{t("No partners yet")}</p>}
      </TrayList>
      <TrayFoot>
        {reuse.length > 0 && <TrayReuse kinds={reuse} />}
        <span className="dt-tray-foot-end">
          <Link href="/partners/groups/new" prefetch={false} onClick={close}>
            <Plus size={13} strokeWidth={1.9} />
            {t("Create a Partner Group")}
          </Link>
          <Link href="/partners" prefetch={false} onClick={close}>
            {t("Partners")}
            <ArrowUpRight size={13} strokeWidth={1.9} />
          </Link>
        </span>
      </TrayFoot>
    </>
  );
}

/** 本轮对话中 Lore 可询问所选智能体的次数。 */
function Budget({ value, onChange }: { value: number | null; onChange: (value: number) => void }) {
  const { t } = useTranslation();
  const current = value ?? BUDGET_MIN;
  return (
    <div className="dt-tray-budget">
      <span>{t("Max rounds Lore may ask")}</span>
      <span className="flex items-center gap-1">
        <button
          type="button"
          aria-label={t("Fewer rounds")}
          disabled={current <= BUDGET_MIN}
          onClick={() => onChange(Math.max(BUDGET_MIN, current - 1))}
        >
          <Minus size={12} />
        </button>
        <span className="dt-tray-budget-value">{value ?? "–"}</span>
        <button
          type="button"
          aria-label={t("More rounds")}
          disabled={current >= BUDGET_MAX}
          onClick={() => onChange(Math.min(BUDGET_MAX, current + 1))}
        >
          <Plus size={12} />
        </button>
      </span>
    </div>
  );
}
