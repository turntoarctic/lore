/**
 * 创建模式可以创作的成果类型。类型是一个适配器：能力、工具、存储和路由
 * 从不依据它分支（见 `deeptutor/services/creations/kinds.py`）；
 * 这张表是 web 客户端的镜像，供托盘菜单、主芯片和草稿卡片使用。
 */

import { UserRound, Wand2, type LucideIcon } from "lucide-react";

export type CreationKind = "skill" | "persona";

export interface CreationKindDef {
  kind: CreationKind;
  icon: LucideIcon;
  /** 该类型自身名称的 i18n 键——复用已有的 "Skill" / "Persona" 条目。 */
  labelKey: string;
  /** 正在创作该类型时输入框占位符的 i18n 键。 */
  placeholderKey: string;
  /** 在创建菜单中该类型下方一行提示的 i18n 键。 */
  hintKey: string;
  /** 草稿卡片头部的 i18n 键（"Skill draft" / "Persona draft"）。 */
  draftHeaderKey: string;
  /** 草稿卡片"管理你的 X"链接标签的 i18n 键。 */
  manageLabelKey: string;
  /** 该类型经批准的草稿之后在哪里管理。 */
  href: string;
}

export const CREATE_KINDS: Record<CreationKind, CreationKindDef> = {
  skill: {
    kind: "skill",
    icon: Wand2,
    labelKey: "Skill",
    placeholderKey: "composer.create.placeholder.skill",
    hintKey: "composer.tray.createHintSkill",
    draftHeaderKey: "composer.create.draft.headerSkill",
    manageLabelKey: "composer.create.manageSkills",
    href: "/space/skills",
  },
  persona: {
    kind: "persona",
    icon: UserRound,
    labelKey: "Persona",
    placeholderKey: "composer.create.placeholder.persona",
    hintKey: "composer.tray.createHintPersona",
    draftHeaderKey: "composer.create.draft.headerPersona",
    manageLabelKey: "composer.create.managePersonas",
    href: "/space/personas",
  },
};

export const CREATION_KIND_ORDER: CreationKind[] = ["skill", "persona"];

export function isCreationKind(value: unknown): value is CreationKind {
  return value === "skill" || value === "persona";
}

export function creationKindDef(value: string | null | undefined): CreationKindDef | null {
  return isCreationKind(value) ? CREATE_KINDS[value] : null;
}

/**
 * 轻量的客户端信号，表示"该类型的草稿刚刚保存"——与
 * `co-writer-events`/`session-events` 相同的形状：输入框的 Skills 菜单
 * 在外壳层级按工作区只获取一次，距离草稿卡片的 Approve 按钮触发之处
 * 很远，因此它需要显式的提醒去重新获取而不是重新加载。
 */
export const CREATIONS_SAVED_EVENT = "lore:creation-saved";

export function notifyCreationSaved(kind: CreationKind): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CREATIONS_SAVED_EVENT, { detail: { kind } }));
}
