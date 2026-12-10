/** 供应商适配器共享的文本/元数据辅助函数。 */

import type { ImportSource } from "./types";

/** 每个可导入智能体来源的面向用户的名称。 */
export const SOURCE_LABEL: Record<ImportSource, string> = {
  claude_code: "Claude Code",
  codex: "Codex",
  chatgpt: "ChatGPT",
};

// harness 注入的、用户从未输入的上下文——剥离它，让导入的对话记录
// 读起来像一段人类对话。
const SYSTEM_REMINDER_RE = /<system-reminder>[\s\S]*?<\/system-reminder>/g;

export function cleanText(text: string): string {
  return text.replace(SYSTEM_REMINDER_RE, "").trim();
}

/** 把 ISO 时间戳转换为 epoch 秒，缺失时使用回退值。 */
export function isoToEpochSeconds(iso: unknown, fallback: number): number {
  if (typeof iso !== "string") return fallback;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms / 1000 : fallback;
}

/** epoch 毫秒时间戳对应的本地自然日 `YYYY-MM-DD`。用作日期选择单元
 *（Codex 按天分组）以及按天对会话分桶。 */
export function epochMsToISODate(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 从消息正文派生的简短单行标题。 */
export function deriveTitle(text: string, max = 80): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= max) return oneLine;
  return oneLine.slice(0, max).trimEnd() + "…";
}

/** 工作目录的最后一段路径，用作紧凑的项目标签。 */
export function projectLabel(cwd: string): string {
  const parts = cwd.split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : cwd || "(unknown)";
}
