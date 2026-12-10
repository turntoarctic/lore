import type { ImportSource } from "./types";

async function hasDir(
  root: FileSystemDirectoryHandle,
  name: string,
): Promise<boolean> {
  try {
    await root.getDirectoryHandle(name);
    return true;
  } catch {
    return false;
  }
}

/**
 * 判断选中的文件夹是 `.claude` 还是 `.codex` home。文件夹名是首要提示；
 * 目录结构作为回退，让改名或复制的文件夹仍可解析。两种形态都不匹配时
 * 返回 `null`（向导会给出友好的"请选择正确的文件夹"提示）。
 */
export async function detectSource(
  root: FileSystemDirectoryHandle,
): Promise<ImportSource | null> {
  const name = root.name.toLowerCase();
  if (name === ".claude") return "claude_code";
  if (name === ".codex") return "codex";

  const [hasProjects, hasSessions] = await Promise.all([
    hasDir(root, "projects"),
    hasDir(root, "sessions"),
  ]);
  if (hasProjects && !hasSessions) return "claude_code";
  if (hasSessions && !hasProjects) return "codex";
  return null;
}
