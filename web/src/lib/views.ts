/** Top-level views and their sidebar categories (Lore's own view model,
 *  modeled on a category bar: home = chat + workbench pages, learning,
 *  resources = materials incl. knowledge, account = partners + settings). */

export type AppView =
  | "chat"
  | "calendar"
  | "kanban"
  | "notebook"
  | "learning"
  | "resources"
  | "knowledge"
  | "partners"
  | "personalization";

export type SidebarCategory = "chat" | "learning" | "resources" | "partners" | "personalization";

export const CATEGORY_OF: Record<AppView, SidebarCategory> = {
  chat: "chat",
  calendar: "chat",
  kanban: "chat",
  notebook: "chat",
  learning: "learning",
  resources: "resources",
  knowledge: "resources",
  partners: "partners",
  personalization: "personalization",
};

/** Sidebar tab definition (workspace tabs + account tabs). */
export const WORKSPACE_TABS = ["chat", "learning", "resources"] as const;
export const ACCOUNT_TABS = ["partners", "personalization"] as const;