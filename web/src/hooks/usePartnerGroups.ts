import { useEffect, useSyncExternalStore } from "react";
import { listPartnerGroups, type PartnerGroup } from "@/utils/partner-groups-api";

/**
 * 该账号可以召集的伙伴组，整个应用只持有一次——输入框的伙伴菜单和
 * 选择菜单的"询问小组"读取同一份列表。与 ``usePartnerRoster`` 策略相同：
 * 窗口获得焦点时刷新，每个 ``STALE_MS`` 至多一次，
 * 进行中的拉取会被合并而不是重复。
 */
interface GroupList {
  groups: PartnerGroup[];
  loading: boolean;
  error: boolean;
}

const STALE_MS = 30_000;
const EMPTY: GroupList = { groups: [], loading: false, error: false };

let current: GroupList = EMPTY;
let loadedAt = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: GroupList) {
  current = next;
  for (const listener of listeners) listener();
}

export function refreshPartnerGroups(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && loadedAt && Date.now() - loadedAt < STALE_MS)
    return Promise.resolve();
  publish({ ...current, loading: true });
  inflight = listPartnerGroups()
    .then((groups) => {
      loadedAt = Date.now();
      publish({ groups, loading: false, error: false });
    })
    .catch(() => publish({ ...current, loading: false, error: true }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePartnerGroups(enabled = true): GroupList {
  const value = useSyncExternalStore(
    subscribe,
    () => current,
    () => EMPTY,
  );
  useEffect(() => {
    if (!enabled) return;
    void refreshPartnerGroups();
    const onFocus = () => void refreshPartnerGroups();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled]);
  return enabled ? value : EMPTY;
}
