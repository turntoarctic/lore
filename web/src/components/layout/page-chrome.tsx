/** Port of DeepTutor's PageChrome: pages hand parts of their header up to
 *  the bar above them (instance / meta / actions slots) via portals. */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type SlotName = "instance" | "meta" | "actions";
type Slots = Record<SlotName, HTMLElement | null>;

const PageChromeContext = createContext<{
  slots: Slots;
  setSlot: (name: SlotName, node: HTMLElement | null) => void;
} | null>(null);

export function PageChromeProvider({ children }: { children: ReactNode }) {
  const [slots, setSlots] = useState<Slots>({ instance: null, meta: null, actions: null });
  const setSlot = useCallback(
    (name: SlotName, node: HTMLElement | null) =>
      setSlots((current) => (current[name] === node ? current : { ...current, [name]: node })),
    [],
  );
  const value = useMemo(() => ({ slots, setSlot }), [slots, setSlot]);
  return <PageChromeContext.Provider value={value}>{children}</PageChromeContext.Provider>;
}

/** The bar's side: a ref callback for the element that receives `name`. */
export function usePageSlotRef(name: SlotName) {
  const setSlot = useContext(PageChromeContext)?.setSlot;
  return useCallback((node: HTMLElement | null) => setSlot?.(name, node), [name, setSlot]);
}

/** Whether the bar above currently offers `name`. */
export function usePageBarOffers(name: SlotName) {
  return Boolean(useContext(PageChromeContext)?.slots[name]);
}

/** The page's side: portal into the bar when it offers `name`, render in
 *  place otherwise (mobile, before mount, layouts without the bar). */
export function PageBarSlot({
  name,
  className,
  children,
}: {
  name: SlotName;
  className?: string;
  children: ReactNode;
}) {
  const target = useContext(PageChromeContext)?.slots[name] ?? null;
  if (target) return createPortal(children, target);
  if (!className) return <>{children}</>;
  return <div data-page-actions={name === "actions" || undefined} className={className}>{children}</div>;
}