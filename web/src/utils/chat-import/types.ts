/**
 * 导入外部编码 CLI 聊天历史所需的共享类型。
 *
 * 流水线分两趟：一个廉价的**扫描**趟列出项目/会话供选择，
 * 然后只对选中的会话做完整**解析**，得到与后端 Pydantic 模型对应的
 * {@link NormalizedSession} 形状。
 */

/** 我们知道如何读取其本地文件夹或导出聊天历史的供应商。 */
export type ImportSource = "claude_code" | "codex" | "chatgpt";

/**
 * 扫描趟发现的会话——包含无需完整解析即可列出和选择的元数据。
 * `handle` 在导入时会再次读取。
 */
export interface SessionRef {
  externalId: string;
  provisionalTitle: string;
  cwd: string;
  /** 本地自然日 `YYYY-MM-DD`。Claude Code 从文件 mtime 推导；
   *  Codex 从 `sessions/YYYY/MM/DD` 目录路径读取。这是 Codex 的选择单元
   *（见 {@link AgentScope}）。 */
  date: string;
  /** epoch 毫秒（File.lastModified）。 */
  lastModified: number;
  sizeBytes: number;
  handle: FileSystemFileHandle;
}

/** 共享一个工作目录的会话——UI 呈现为一个项目。 */
export interface ProjectGroup {
  cwd: string;
  label: string;
  sessions: SessionRef[];
}

/**
 * 一个智能体"拥有"什么——即用户在导入时勾选的选择单元集合。
 * 同步会重新扫描文件夹，但只保留单元仍在范围内的会话，
 * 于是所选单元内的新对话会流入，其余一切被挡在外面。
 * `all` 是旧版/不限范围（不过滤）。
 */
export type AgentScope =
  | { kind: "all" }
  | { kind: "projects"; cwds: string[] }
  | { kind: "dates"; days: string[] };

/** 选择智能体导入内容时切分来源的维度。 */
export type SelectionUnit = "projects" | "dates";

/** 导入/范围选择器中一个可勾选的单元（一个项目或一天）。 */
export interface SelectGroup {
  /** 与存入 {@link AgentScope} 的值匹配（一个 cwd 或 `YYYY-MM-DD`）。 */
  key: string;
  label: string;
  sublabel?: string;
  sessions: SessionRef[];
}

export interface ScanResult {
  source: ImportSource;
  /** 所选目录的句柄——被持久化，使智能体可以再次同步。 */
  handle: FileSystemDirectoryHandle;
  projects: ProjectGroup[];
}

/** 规范化上传载荷中的一条消息（与后端模型对应）。 */
export interface NormalizedMessage {
  role: "user" | "assistant";
  content: string;
  /** epoch 秒；来源行没有时间戳时省略。 */
  created_at?: number;
  metadata?: Record<string, unknown>;
}

/** 准备好 POST 到 `/api/imports/chat-history` 的会话。 */
export interface NormalizedSession {
  external_id: string;
  title: string;
  source_cwd: string;
  /** epoch 秒。 */
  created_at: number;
  updated_at: number;
  messages: NormalizedMessage[];
}

export type ImportScanErrorCode =
  "unsupported_browser" | "not_recognized" | "invalid_export" | "aborted";

export class ImportScanError extends Error {
  code: ImportScanErrorCode;
  constructor(code: ImportScanErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ImportScanError";
    this.code = code;
  }
}
