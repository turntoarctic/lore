/** Top-level views and their sidebar categories (Lore's own view model,
 *  modeled on a category bar: home = chat + workbench pages, learning,
 *  resources = materials incl. knowledge, account = personalization). */

export type AppView =
  | "chat"
  | "calendar"
  | "kanban"
  | "notebook"
  | "learning"
  | "notes"
  | "study-log"
  | "practice"
  | "resources"
  | "knowledge"
  | "personalization";

export type SidebarCategory = "chat" | "learning" | "resources" | "personalization";

export const CATEGORY_OF: Record<AppView, SidebarCategory> = {
  chat: "chat",
  calendar: "chat",
  kanban: "chat",
  notebook: "resources",
  learning: "learning",
  notes: "resources",
  "study-log": "resources",
  practice: "resources",
  resources: "resources",
  knowledge: "resources",
  personalization: "personalization",
};

/** Sidebar tab definition (workspace tabs + account tabs). */
export const WORKSPACE_TABS = ["chat", "learning", "resources"] as const;
export const ACCOUNT_TABS = ["personalization"] as const;