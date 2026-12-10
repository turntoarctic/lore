import { useEffect, useState } from "react";
import { getPartner } from "@/utils/partners-api";
import { getPartnerGroup } from "@/utils/partner-groups-api";

/** 读取与重试相同的每轮快照，包括已恢复的历史。 */
export function useConsultationReference(config?: Record<string, unknown>) {
  const groupId = config?.partner_discussion_group_id;
  const partnerId = config?.consult_partner_id;
  const kind = typeof groupId === "string" && groupId ? "partner_group" : "partner";
  const value = kind === "partner_group" ? groupId : partnerId;
  const id = typeof value === "string" ? value : "";
  const key = `${kind}:${id}`;
  const [resolved, setResolved] = useState({ key: "", name: "" });

  useEffect(() => {
    if (!id) return;
    let active = true;
    const request = kind === "partner_group" ? getPartnerGroup(id) : getPartner(id);
    void request.then(entity => {
      if (active) setResolved({ key, name: entity.name });
    }).catch(() => {
      // 已删除或不可用的资源仍按其存储的标识显示。
    });
    return () => { active = false; };
  }, [id, key, kind]);

  return id ? { id, kind, name: resolved.key === key ? resolved.name : id } : null;
}
