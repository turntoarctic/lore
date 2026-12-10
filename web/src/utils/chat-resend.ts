import { buildVisiblePath, type BranchMessage } from "./message-branches";

type MessageId = number | string;

interface ChatBranchMessage extends BranchMessage {
  role: "user" | "assistant" | "system";
  /** 该提交从未到达服务端时设置（#1594）：该回合没有留下助手行，
   *  因此未发送的用户行就是重试句柄。 */
  failedSubmission?: boolean;
  /** 配额回退保留了文本，但缺少可安全重发的上下文。 */
  failedSubmissionNeedsReview?: boolean;
  failedSubmissionNoLlmAccess?: boolean;
  orphanedFailedTurn?: { retryable: boolean };
}

/** 只有当失败回合的尾部位于可见分支上时才能重试：
 *  即失败的助手回复，或被标记为从未发送的用户行。 */
export function isFailedTurnVisible<T extends ChatBranchMessage>(
  messages: T[],
  selectedBranches: Record<string, number>,
  status: string,
  isStreaming: boolean,
): boolean {
  if (isStreaming || (status !== "failed" && status !== "rejected")) return false;
  const tail = messages[messages.length - 1];
  if (tail?.role === "assistant") {
    return buildVisiblePath(messages, selectedBranches).messages.at(-1) === tail;
  }
  if (tail?.role === "user" && tail.failedSubmission &&
      !tail.failedSubmissionNeedsReview) {
    return buildVisiblePath(messages, selectedBranches).messages.at(-1) === tail;
  }
  if (tail?.role === "user" && tail.orphanedFailedTurn?.retryable) {
    return buildVisiblePath(messages, selectedBranches).messages.at(-1) === tail;
  }
  return false;
}

interface LocalMessage {
  id?: MessageId;
  parentMessageId?: MessageId | null;
  failedSubmissionId?: string;
}

interface RemoteMessage {
  id: MessageId;
  role: "user" | "assistant" | "system";
  content: string;
  parent_message_id?: MessageId | null;
  metadata?: Record<string, unknown>;
}

interface RemoteSession {
  status?: string | null;
  active_turns?: readonly unknown[];
  messages?: readonly RemoteMessage[];
}

type ReplayDecision =
  | { kind: "refresh" }
  | { kind: "regenerate" }
  | { kind: "reconcile_regenerate"; userId: MessageId }
  | { kind: "resend" };

function isPersistedId(id: unknown): id is MessageId {
  return (typeof id === "number" && id > 0) ||
    (typeof id === "string" && id.length > 0);
}

function sameParent(left: MessageId | null | undefined, right: MessageId | null | undefined): boolean {
  return left == null ? right == null : right != null && String(left) === String(right);
}

/** 把这个失败回合与会话中更早的已完成回合区分开。 */
export function decideFailedTurnReplay(
  localMessages: readonly LocalMessage[],
  lastUser: LocalMessage & { requestSnapshot: { content: string } },
  remote: RemoteSession,
): ReplayDecision {
  if (remote.active_turns?.length) return { kind: "refresh" };
  const knownIds = new Set(
    localMessages.filter((message) => isPersistedId(message.id)).map((message) => String(message.id)),
  );
  const newRows = (remote.messages ?? []).filter(
    (message) => message.role !== "system" && !knownIds.has(String(message.id)),
  );

  if (isPersistedId(lastUser.id)) {
    return newRows.length > 0 || remote.status === "completed"
      ? { kind: "refresh" }
      : { kind: "regenerate" };
  }

  if (lastUser.failedSubmissionId) {
    const rows = remote.messages ?? [];
    const ownRowIndex = rows.findIndex(
      (message) => message.role === "user" &&
        message.metadata?.client_submission_id === lastUser.failedSubmissionId,
    );
    if (ownRowIndex < 0) return { kind: "resend" };
    const ownRow = rows[ownRowIndex];
    // 重新生成作用于服务端最新的用户回合。在本回合的行持久化之后，
    // 另一个标签页可能提交了更新的回合。
    if (rows.slice(ownRowIndex + 1).some((message) => message.role === "user")) {
      return { kind: "refresh" };
    }
    return ["failed", "rejected", "cancelled"].includes(remote.status ?? "") &&
      sameParent(ownRow.parent_message_id, lastUser.parentMessageId)
      ? { kind: "reconcile_regenerate", userId: ownRow.id }
      : { kind: "refresh" };
  }

  const persistedUser = [...newRows].reverse().find((message) => message.role === "user");
  if (persistedUser) {
    return ["failed", "rejected", "cancelled"].includes(remote.status ?? "") &&
      persistedUser.content === lastUser.requestSnapshot.content &&
      sameParent(persistedUser.parent_message_id, lastUser.parentMessageId)
      ? { kind: "reconcile_regenerate", userId: persistedUser.id }
      : { kind: "refresh" };
  }
  return newRows.length > 0 ? { kind: "refresh" } : { kind: "resend" };
}
