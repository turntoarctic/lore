/**
 * 导入的"智能体"的客户端注册表。一个智能体是单个源文件夹（`.claude` 或
 * `.codex` home）的*命名、有范围*的切片：用户可以从同一个文件夹中切分出
 * 多个智能体（例如"Lore 工作"与"研究"）。我们把每个智能体的
 * `FileSystemDirectoryHandle` 存在 IndexedDB 中——句柄可结构化克隆但
 * 不可 JSON 序列化——这样以后无需重新挑选文件夹就能再次同步
 * （全新会话需要重新授权）。
 *
 * 对话本身保存在后端；这个注册表只补充文件夹句柄、用户选择的名称，
 * 以及决定刷新时拉取什么内容的 {@link AgentScope}。
 */

import { SOURCE_LABEL } from "./shared";
import { randomUuid } from "../random-uuid";
import type { AgentScope, ImportSource } from "./types";

export interface ImportAgent {
  /** 稳定的客户端 id；同时写入每个导入会话的偏好（`import.agent_id`），
   *  让后端能够按智能体对会话分组。 */
  id: string;
  /** 用户可编辑的显示名称。 */
  name: string;
  source: ImportSource;
  folderName: string;
  handle: FileSystemDirectoryHandle;
  /** 该智能体拥有的项目/日期——决定按范围重新同步。 */
  scope: AgentScope;
  /** epoch 毫秒。 */
  createdAt: number;
  /** 最近一次成功同步的 epoch 毫秒。 */
  lastSyncAt: number;
}

const DB_NAME = "lore-chat-import";
const STORE = "agents";
// v2：存储键从 `source`（每个源一个智能体）改为生成的 `id`
//（每个源可有多个命名、有范围的智能体）。见下方的 `migrate`。
const DB_VERSION = 2;

interface LegacyAgent {
  source: ImportSource;
  folderName: string;
  handle: FileSystemDirectoryHandle;
  lastSyncAt: number;
}

/** 把 v1（以 source 为键）的记录延续为不限范围、已命名的智能体。 */
function migrateLegacy(old: LegacyAgent): ImportAgent {
  return {
    id: `${old.source}-legacy`,
    name: SOURCE_LABEL[old.source] ?? old.source,
    source: old.source,
    folderName: old.folderName,
    handle: old.handle,
    scope: { kind: "all" },
    createdAt: old.lastSyncAt || 0,
    lastSyncAt: old.lastSyncAt || 0,
  };
}

function migrate(
  db: IDBDatabase,
  txn: IDBTransaction,
  oldVersion: number,
): void {
  if (!db.objectStoreNames.contains(STORE)) {
    db.createObjectStore(STORE, { keyPath: "id" });
    return;
  }
  if (oldVersion < 2) {
    // v1 存储以 `source` 为键；IndexedDB 无法就地修改 keyPath，因此先读出
    // 旧行，删除该 store，再以 `id` 为键重建。用游标读取可以让
    // versionchange 事务保持存活，直到我们在其最终回调中重建并重新填充。
    const legacy: LegacyAgent[] = [];
    const cursorReq = txn.objectStore(STORE).openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        legacy.push(cursor.value as LegacyAgent);
        cursor.continue();
        return;
      }
      db.deleteObjectStore(STORE);
      const next = db.createObjectStore(STORE, { keyPath: "id" });
      for (const old of legacy) next.put(migrateLegacy(old));
    };
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      migrate(request.result, request.transaction!, event.oldVersion);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = run(transaction.objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => db.close();
      }),
  );
}

/** 新的、按源区分命名空间的智能体 id。 */
export function newAgentId(source: ImportSource): string {
  return `${source}-${randomUuid()}`;
}

export async function saveAgent(agent: ImportAgent): Promise<void> {
  await tx("readwrite", (store) => store.put(agent));
}

export async function getAgents(): Promise<ImportAgent[]> {
  try {
    return (
      (await tx<ImportAgent[]>("readonly", (store) => store.getAll())) ?? []
    );
  } catch {
    return [];
  }
}

export async function getAgent(id: string): Promise<ImportAgent | undefined> {
  try {
    return await tx<ImportAgent | undefined>("readonly", (store) =>
      store.get(id),
    );
  } catch {
    return undefined;
  }
}

export async function deleteAgent(id: string): Promise<void> {
  await tx("readwrite", (store) => store.delete(id));
}

/**
 * 确保持久化句柄的读取权限；授权已失效时（例如新开的浏览器会话），
 * 在用户手势中请求授权。用户拒绝或句柄过期时返回 false。
 */
export async function ensureReadPermission(
  handle: FileSystemDirectoryHandle,
): Promise<boolean> {
  const opts = { mode: "read" as const };
  try {
    if ((await handle.queryPermission?.(opts)) === "granted") return true;
    return (await handle.requestPermission?.(opts)) === "granted";
  } catch {
    return false;
  }
}
