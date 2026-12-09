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
  | "chat-history"
  | "personalization";

export type SidebarCategory = "chat" | "learning" | "resources" | "personalization";

export const CATEGORY_OF: Record<AppView, SidebarCategory> = {
  chat: "chat",
  calendar: "chat",
  kanban: "chat",
  notebook: "resources",
  learning: "learning",
  notes: "chat",
  "study-log": "resources",
  practice: "resources",
  resources: "resources",
  knowledge: "resources",
  "chat-history": "resources",
  personalization: "personalization",
};

/** Sidebar tab definition (workspace tabs + account tabs). */
export const WORKSPACE_TABS = ["chat", "learning", "resources"] as const;
export const ACCOUNT_TABS = ["personalization"] as const;

/** AppView ↔ 路径(单一事实源;未知路径回落 chat) */
export const PATH_OF: Record<AppView, string> = {
  chat: "/chat",
  calendar: "/calendar",
  kanban: "/kanban",
  notebook: "/notebook",
  learning: "/learning",
  notes: "/notes",
  "study-log": "/study-log",
  practice: "/practice",
  resources: "/resources",
  knowledge: "/knowledge",
  "chat-history": "/chat-history",
  personalization: "/personalization",
};