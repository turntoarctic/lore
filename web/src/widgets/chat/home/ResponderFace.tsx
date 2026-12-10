/**
 * 侧聊回答者的标识：伙伴自己的头像、伙伴小组的 emoji、
 * 已连接智能体的图标、Dito 的对话气泡。标签页与输入框的
 * 回答者菜单都绘制它，使侧聊无论在哪里显示都与其对象一致。
 */

import { Bot, MessagesSquare, UsersRound } from "lucide-react";
import { agentGlyph } from "@/widgets/agents/agent-icons";
import PartnerAvatar from "@/widgets/partners/PartnerAvatar";
import { usePartnerGroups } from "@/hooks/usePartnerGroups";
import { usePartnerRoster } from "@/hooks/usePartnerRoster";
import type { SideChatResponder } from "@/utils/side-chat";

export default function ResponderFace({
  responder,
  agents = [],
  size = 14,
}: {
  responder: SideChatResponder;
  /** 已连接智能体，用于区分不同智能体的类型（和图标）。 */
  agents?: { name: string; kind?: string }[];
  size?: number;
}) {
  const { partners } = usePartnerRoster(responder.kind === "partner");
  const { groups } = usePartnerGroups(responder.kind === "partner_group");
  if (responder.kind === "partner") {
    const partner = partners.find((item) => item.partner_id === responder.id);
    return (
      <PartnerAvatar
        name={partner?.name ?? responder.name}
        emoji={partner?.emoji}
        color={partner?.color}
        image={partner?.avatar}
        size={size + 2}
        className="shrink-0"
      />
    );
  }
  if (responder.kind === "partner_group") {
    const emoji = groups.find((item) => item.group_id === responder.id)?.emoji;
    return emoji ? (
      <span
        aria-hidden="true"
        className="shrink-0 leading-none"
        style={{ fontSize: size - 1 }}
      >
        {emoji}
      </span>
    ) : (
      <UsersRound size={size} strokeWidth={1.8} className="shrink-0" />
    );
  }
  if (responder.kind === "subagent") {
    const kind = agents.find((item) => item.name === responder.id)?.kind;
    // 存于对象中：glyph 是模块常量，而不是在此处创建的组件。
    const glyph = { Icon: agentGlyph(kind) ?? Bot };
    return <glyph.Icon size={size} className="shrink-0" />;
  }
  return <MessagesSquare size={size} strokeWidth={1.8} className="shrink-0" />;
}
