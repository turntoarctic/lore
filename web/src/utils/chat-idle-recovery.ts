import { buildResumeTurn } from "@/api/parse/turn-command";

interface IdleTurnRecoveryInput {
  isStreaming: boolean;
  hasPendingUserInput: boolean;
  activeTurnId: string | null;
  lastSeq: number;
  updatedAt: number;
  now: number;
  idleTimeoutMs: number;
}

export type IdleTurnRecoveryDecision =
  | { kind: "none" }
  | { kind: "resubscribe"; message: ReturnType<typeof buildResumeTurn> }
  | { kind: "reconcile" };

/**
 * 决定客户端空闲看门狗应当做什么。
 *
 * WebSocket 安静并不能证明服务端回合已失败。长时间的研究类工具调用
 * 在数分钟内不发出任何事件是正常的，而且当浏览器短暂断开时，后端会让
 * 回合保持存活。当已知服务端回合 id 时，从最后接收到的序号开始重新订阅，
 * 从而重放被缓冲的事件（包括错过的终止事件）。
 */
export function decideIdleTurnRecovery(
  input: IdleTurnRecoveryInput,
): IdleTurnRecoveryDecision {
  if (!input.isStreaming || input.hasPendingUserInput) return { kind: "none" };
  if (input.now - input.updatedAt <= input.idleTimeoutMs) {
    return { kind: "none" };
  }
  if (!input.activeTurnId) return { kind: "reconcile" };
  return {
    kind: "resubscribe",
    message: buildResumeTurn({
      turnId: input.activeTurnId,
      afterSeq: input.lastSeq,
    }),
  };
}

/**
 * 存储的 `running` 状态是否仍描述一个活着的回合。
 *
 * 后端在回合开始时把会话状态置为 `running`，并在回合到达终止状态时清除它。
 * 在回合中途死掉的进程——崩溃、重启、被杀死的开发服务器——永远没有机会
 * 清除它，于是这一行会永远写着 `running`。打开这样的会话过去会把整个界面
 * 置于"回答中"：输入框显示 Stop 而不是 Send，学习者什么也说不了，而同时也
 * 没有任何流式内容可供他们停止。空闲看门狗也救不了它，因为加载会话会用
 * 加载时间盖在 `updatedAt` 上，这让一个四天前的回合在每个心跳看起来都像
 * 刚刚活跃。
 *
 * "新鲜度"就是区分两种情况的关键。真正在运行的回合刚被触碰过——
 * 这正是空闲看门狗已经信任的信号，因此这里复用它的窗口
 * （设置 › 网络），而不是发明第二个"太安静"的定义。超过该窗口后，
 * 这个状态就是过期的簿记，而不是活着的回合，本地如实的答案是 `idle`：
 * 我们不知道它是完成了还是失败了，只知道它现在没有在发生。
 */
export function resolveLoadedRunStatus<T extends string>(
  status: T,
  lastActivityAt: number,
  now: number,
  idleTimeoutMs: number,
): T | "idle" {
  if (status !== "running") return status;
  // 没有可用的时间戳：信任服务端而不是猜测。
  if (!Number.isFinite(lastActivityAt) || lastActivityAt <= 0) return status;
  if (now - lastActivityAt <= idleTimeoutMs) return status;
  return "idle";
}
