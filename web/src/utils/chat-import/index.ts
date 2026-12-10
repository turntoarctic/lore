/**
 * 聊天历史导入的公共入口。用户挑选一个 `.claude` 或 `.codex` 文件夹；
 * 我们检测是哪一种，扫描其中的项目/会话，并在后续把选中的会话解析为
 * 上传载荷。所有文件读取都在浏览器中通过 File System Access API 完成——
 * 这些文件位于用户机器上，而不是服务器上。
 */

import { parseClaudeSession, scanClaude } from "./claude-code";
export { parseChatGptExport, parseChatGptExportFile } from "./chatgpt";
import { parseCodexSession, scanCodex } from "./codex";
import { detectSource } from "./detect";
import { projectLabel } from "./shared";
import {
  type AgentScope,
  ImportScanError,
  type ImportSource,
  type NormalizedSession,
  type ScanResult,
  type SelectGroup,
  type SelectionUnit,
  type SessionRef,
} from "./types";

export * from "./types";
export { SOURCE_LABEL, epochMsToISODate, projectLabel } from "./shared";

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.showDirectoryPicker === "function"
  );
}

/** 打开操作系统的文件夹选择器，然后扫描所选目录。 */
export async function pickAndScan(): Promise<ScanResult> {
  if (!isFileSystemAccessSupported()) {
    throw new ImportScanError("unsupported_browser");
  }
  let root: FileSystemDirectoryHandle;
  try {
    root = await window.showDirectoryPicker!({
      id: "lore-chat-import",
      mode: "read",
    });
  } catch {
    // 用户关闭了选择器。
    throw new ImportScanError("aborted");
  }
  return scanDirectory(root);
}

export async function scanDirectory(
  root: FileSystemDirectoryHandle,
): Promise<ScanResult> {
  const source = await detectSource(root);
  if (!source) throw new ImportScanError("not_recognized");
  const projects =
    source === "claude_code" ? await scanClaude(root) : await scanCodex(root);
  return { source, handle: root, projects };
}

/** 来源的切分维度：Codex 按天，Claude Code 按项目。 */
export function selectionUnit(source: ImportSource): SelectionUnit {
  return source === "codex" ? "dates" : "projects";
}

/**
 * 把扫描到的会话压平为选择器展示的可勾选单元——Codex 按自然日，
 * Claude Code 按项目。每个单元的 `key` 正是进入 {@link AgentScope} 的值，
 * 因此同一个值既驱动选择，也驱动之后的范围过滤。
 */
export function buildSelectGroups(scan: ScanResult): SelectGroup[] {
  const refs = scan.projects.flatMap((p) => p.sessions);
  if (selectionUnit(scan.source) === "dates") {
    const byDate = new Map<string, SessionRef[]>();
    for (const ref of refs) {
      const key = ref.date || "(unknown)";
      const arr = byDate.get(key) ?? [];
      arr.push(ref);
      byDate.set(key, arr);
    }
    return Array.from(byDate.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, sessions]) => ({ key, label: key, sessions }));
  }
  return scan.projects.map((p) => ({
    key: p.cwd,
    label: p.label || projectLabel(p.cwd),
    sublabel: p.cwd,
    sessions: p.sessions,
  }));
}

/**
 * 只保留选择单元仍在智能体范围内的会话。
 * 这让刷新既尊重用户当初的勾选，又能拉进所选单元内新建的对话。
 */
export function filterRefsByScope(
  refs: SessionRef[],
  scope: AgentScope,
): SessionRef[] {
  if (scope.kind === "all") return refs;
  if (scope.kind === "projects") {
    const set = new Set(scope.cwds);
    return refs.filter((r) => set.has(r.cwd));
  }
  const set = new Set(scope.days);
  return refs.filter((r) => set.has(r.date));
}

/** 完整解析选中的会话；损坏/不可读的会话会被跳过，
 *  而不是中断整批。 */
export async function parseSessions(
  source: ImportSource,
  refs: SessionRef[],
  onProgress?: (done: number, total: number) => void,
): Promise<NormalizedSession[]> {
  const parser =
    source === "claude_code" ? parseClaudeSession : parseCodexSession;
  const out: NormalizedSession[] = [];
  let done = 0;
  for (const ref of refs) {
    try {
      const parsed = await parser(ref);
      if (parsed && parsed.messages.length) out.push(parsed);
    } catch {
      // 跳过这份对话记录
    }
    onProgress?.(++done, refs.length);
  }
  return out;
}
