/** Keyboard shortcuts (DeepTutor's shortcuts.ts, trimmed to Lore's surfaces). */

export interface Shortcut {
  key: string; // case-insensitive KeyboardEvent.key
  mod?: boolean; // Ctrl on Windows/Linux, Cmd on macOS
  shift?: boolean;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Cmd on macOS, Ctrl elsewhere. */
export const MOD_LABEL = isMac ? "⌘" : "Ctrl";

export const SHORTCUTS = {
  search: { key: "k", mod: true } as Shortcut,
  newChat: { key: "o", mod: true, shift: true } as Shortcut,
};

export function shortcutLabel(shortcut: Shortcut): string {
  const parts: string[] = [];
  if (shortcut.mod) parts.push(MOD_LABEL);
  if (shortcut.shift) parts.push("Shift");
  parts.push(shortcut.key.toUpperCase());
  return parts.join(isMac ? "" : "+");
}

export function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut): boolean {
  if (event.key.toLowerCase() !== shortcut.key.toLowerCase()) return false;
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  if (Boolean(shortcut.mod) !== modPressed) return false;
  if (Boolean(shortcut.shift) !== event.shiftKey) return false;
  return true;
}