/**
 * Codex 适配器。会话位于
 * `~/.codex/sessions/YYYY/MM/DD/rollout-<ts>-<uuid>.jsonl`，按日期而非项目
 * 划分，因此我们读取每个文件的 `session_meta.cwd` 并自行分组。较旧的文件把
 * 对话记录放在干净的 `event_msg` 层（user_message / agent_message）上，
 * 从那里读取；当前版本放在 `response_item` 消息中，其 user 侧还带有
 * harness 自身注入的上下文（见 `isHarnessInjectedTurn`）。推理与子智能体
 *（`thread_source: "subagent"`）会话在两种情况下都会跳过。
 */

import { iterLines, parseJsonl, readHead } from "./streaming";
import {
  cleanText,
  deriveTitle,
  epochMsToISODate,
  isoToEpochSeconds,
  projectLabel,
} from "./shared";
import type {
  NormalizedMessage,
  NormalizedSession,
  ProjectGroup,
  SessionRef,
} from "./types";

const SCAN_HEAD_BYTES = 64 * 1024;

interface CodexLine {
  timestamp?: string;
  type?: string;
  payload?: Record<string, unknown>;
}

function readMeta(lines: CodexLine[]): {
  cwd: string;
  id: string;
  isSubagent: boolean;
} {
  const meta = lines.find((l) => l.type === "session_meta")?.payload ?? {};
  return {
    cwd: typeof meta.cwd === "string" ? meta.cwd : "",
    id: typeof meta.id === "string" ? meta.id : "",
    isSubagent: meta.thread_source === "subagent",
  };
}

function eventMessage(line: CodexLine): NormalizedMessage | null {
  if (line.type !== "event_msg") return null;
  const p = line.payload ?? {};
  let role: "user" | "assistant";
  if (p.type === "user_message") role = "user";
  else if (p.type === "agent_message") role = "assistant";
  else return null;
  const content = cleanText(typeof p.message === "string" ? p.message : "");
  if (!content) return null;
  const created = isoToEpochSeconds(line.timestamp, 0);
  return { role, content, created_at: created || undefined };
}

/** 顶层元素的开始标签，捕获其名称。 */
const OPEN_TAG_RE = /^<([a-z][a-z0-9_-]*)(\s[^>]*)?>/;

/**
 * 判断一个用户回合是否由 harness 写入，而非本人输入。
 *
 * Codex 以 `role: "user"` 条目的形式把自身上下文交付给模型——
 * `<environment_context>`、`<recommended_plugins>`、`<skill>`、`<task>`、
 * `<heartbeat>`、`<turn_aborted>`、`<codex_internal_context>` 等等；
 * 在 631 个本地 rollout 中共有十种不同的标签，约占磁盘上每个用户回合的
 * 三分之一。原样导入的话，它们会变成"学习者自己的话"，而第一个还会
 * 成为会话标题。
 *
 * 标签名不是判断依据——那张清单只会增长，出现新标签就会直接漏过。
 * 每个注入回合的共同点是它*只包含*标记：一个或多个配平的顶层元素，
 * 周围没有任何属于本人的散文。因此：消费掉顶层元素，如果还剩下任何一个
 * 其他字符，这就是一个人的消息。
 *
 * 这是安全的方向，而且确实在做实事。Codex 会在附件回合前加上
 * `<image name=[Image #1]></image>`，然后才是真正的问题——本地有 76 个
 * 这样的回合，每一个都被保留，因为问题位于元素之外。任何含糊的情况
 *（同名嵌套标签、未闭合的标签、属性中包含 `>`）都会以未匹配状态退出
 * 循环，同样被保留。把标题输给一个我们没认出的块只是瑕疵；
 * 吞掉别人真正输入的句子则不可接受。
 */
function isHarnessInjectedTurn(text: string): boolean {
  let rest = text.trim();
  let sawElement = false;
  while (rest) {
    const open = OPEN_TAG_RE.exec(rest);
    if (!open) return false;
    const closing = `</${open[1]}>`;
    const end = rest.indexOf(closing, open[0].length);
    if (end === -1) return false;
    rest = rest.slice(end + closing.length).trim();
    sawElement = true;
  }
  return sawElement;
}

function responseItemMessage(line: CodexLine): NormalizedMessage | null {
  if (line.type !== "response_item") return null;
  const p = line.payload ?? {};
  if (p.type !== "message" || (p.role !== "user" && p.role !== "assistant")) {
    return null;
  }
  if (!Array.isArray(p.content)) return null;

  const parts = p.content.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const block = item as Record<string, unknown>;
    if (block.type !== "input_text" && block.type !== "output_text") return [];
    return typeof block.text === "string" ? [block.text] : [];
  });
  const content = cleanText(parts.join("\n\n"));
  if (!content) return null;
  // 只针对 user 侧：助手回合无论如何都是模型的回答，
  // 且不会携带这些块。
  if (p.role === "user" && isHarnessInjectedTurn(content)) return null;
  const created = isoToEpochSeconds(line.timestamp, 0);
  return { role: p.role, content, created_at: created || undefined };
}

function preferredMessages(lines: CodexLine[]): NormalizedMessage[] {
  const legacy = lines.map(eventMessage).filter((message) => message !== null);
  if (legacy.length) return legacy;
  return lines.map(responseItemMessage).filter((message) => message !== null);
}

/** 一个扫描到的文件，加上从其目录路径恢复出的 `YYYY-MM-DD`。 */
interface CodexFile {
  handle: FileSystemFileHandle;
  date: string;
}

/** 把 `sessions/2026/06/14` 目录路径转换为 `2026-06-14`。 */
function dateFromTrail(trail: string[]): string {
  const nums = trail.filter((seg) => /^\d+$/.test(seg));
  if (nums.length < 3) return "";
  const [y, m, d] = nums;
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

async function walkJsonl(
  dir: FileSystemDirectoryHandle,
  out: CodexFile[],
  trail: string[] = [],
): Promise<void> {
  for await (const entry of dir.values()) {
    if (entry.kind === "directory") {
      await walkJsonl(entry as FileSystemDirectoryHandle, out, [
        ...trail,
        entry.name,
      ]);
    } else if (entry.name.endsWith(".jsonl")) {
      out.push({
        handle: entry as FileSystemFileHandle,
        date: dateFromTrail(trail),
      });
    }
  }
}

export async function scanCodex(
  root: FileSystemDirectoryHandle,
): Promise<ProjectGroup[]> {
  const sessionsDir = await root.getDirectoryHandle("sessions");
  const files: CodexFile[] = [];
  await walkJsonl(sessionsDir, files);

  const byCwd = new Map<string, SessionRef[]>();
  for (const { handle, date } of files) {
    const file = await handle.getFile();
    const head = parseJsonl(
      await readHead(file, SCAN_HEAD_BYTES),
    ) as CodexLine[];
    const meta = readMeta(head);
    if (meta.isSubagent) continue;
    const cwd = meta.cwd || "(unknown)";
    const firstUser = preferredMessages(head).find((m) => m.role === "user");
    const ref: SessionRef = {
      externalId: meta.id || handle.name.replace(/\.jsonl$/, ""),
      provisionalTitle: firstUser ? deriveTitle(firstUser.content) : "",
      cwd,
      date: date || epochMsToISODate(file.lastModified),
      lastModified: file.lastModified,
      sizeBytes: file.size,
      handle,
    };
    const arr = byCwd.get(cwd) ?? [];
    arr.push(ref);
    byCwd.set(cwd, arr);
  }

  const groups: ProjectGroup[] = [];
  for (const [cwd, sessions] of byCwd) {
    sessions.sort((a, b) => b.lastModified - a.lastModified);
    groups.push({ cwd, label: projectLabel(cwd), sessions });
  }
  groups.sort(
    (a, b) =>
      (b.sessions[0]?.lastModified ?? 0) - (a.sessions[0]?.lastModified ?? 0),
  );
  return groups;
}

export async function parseCodexSession(
  ref: SessionRef,
): Promise<NormalizedSession | null> {
  const file = await ref.handle.getFile();
  const legacyMessages: NormalizedMessage[] = [];
  const responseItemMessages: NormalizedMessage[] = [];
  let cwd = ref.cwd;
  let isSubagent = false;

  for await (const line of iterLines(file)) {
    let rec: CodexLine;
    try {
      rec = JSON.parse(line) as CodexLine;
    } catch {
      continue;
    }
    if (rec.type === "session_meta") {
      const p = rec.payload ?? {};
      if (typeof p.cwd === "string") cwd = p.cwd;
      if (p.thread_source === "subagent") isSubagent = true;
      continue;
    }
    const legacyMessage = eventMessage(rec);
    if (legacyMessage) legacyMessages.push(legacyMessage);
    const responseItem = responseItemMessage(rec);
    if (responseItem) responseItemMessages.push(responseItem);
  }

  const messages = legacyMessages.length ? legacyMessages : responseItemMessages;
  if (isSubagent || !messages.length) return null;
  const fallbackTs = file.lastModified / 1000;
  const firstTs = messages.find((m) => m.created_at)?.created_at ?? fallbackTs;
  const lastTs =
    [...messages].reverse().find((m) => m.created_at)?.created_at ?? fallbackTs;
  return {
    external_id: ref.externalId,
    title: ref.provisionalTitle || deriveTitle(messages[0].content),
    source_cwd: cwd,
    created_at: firstTs,
    updated_at: lastTs,
    messages,
  };
}
