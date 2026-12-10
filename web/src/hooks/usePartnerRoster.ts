import { useEffect, useSyncExternalStore } from "react";
import { listPartners, type PartnerInfo } from "@/utils/partners-api";

/**
 * 该账号可以对话的伙伴，整个应用只持有一次。
 *
 * 输入框的菜单和每一条提到伙伴的会话记录行都读取同一份列表，
 * 因此它只拉取一次并共享，而不是每个使用方各拉一份。窗口重新获得焦点时
 * 刷新——在另一个标签页新建或重命名的伙伴会显示出来——但每个 `STALE_MS`
 * 至多一次，且已在途中的拉取会被合并而不是重复。除这一份列表外不保留任何东西。
 */
interface Roster {
  partners: PartnerInfo[];
  loading: boolean;
  error: boolean;
}

const STALE_MS = 30_000;

let roster: Roster = { partners: [], loading: false, error: false };
let loadedAt = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: Roster) {
  roster = next;
  for (const listener of listeners) listener();
}

/** 在没有持有新鲜列表且没有拉取在进行时才拉取列表。 */
export function refreshPartnerRoster(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && loadedAt && Date.now() - loadedAt < STALE_MS) return Promise.resolve();
  publish({ ...roster, loading: true });
  inflight = listPartners()
    .then((partners) => {
      loadedAt = Date.now();
      publish({ partners, loading: false, error: false });
    })
    .catch(() => publish({ ...roster, loading: false, error: true }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const EMPTY: Roster = { partners: [], loading: false, error: false };

export function usePartnerRoster(enabled = true): Roster {
  const value = useSyncExternalStore(subscribe, () => roster, () => EMPTY);
  useEffect(() => {
    if (!enabled) return;
    void refreshPartnerRoster();
    const onFocus = () => void refreshPartnerRoster();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled]);
  return enabled ? value : EMPTY;
}

/** 按 id 从共享列表中取一个伙伴；加载完成前为 undefined。 */
export function usePartner(partnerId: string | null | undefined): PartnerInfo | undefined {
  const { partners } = usePartnerRoster(Boolean(partnerId));
  return partnerId ? partners.find((partner) => partner.partner_id === partnerId) : undefined;
}
