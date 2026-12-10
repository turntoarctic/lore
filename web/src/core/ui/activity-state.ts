/**
 * 单件工作的状态。
 *
 * 放在 `shared/` 而不是活动组件旁边，是因为*计算*这些状态的纯逻辑
 * （`lib/book-activity.ts` 及其后续）不得从 `components/` 导入——因此
 * 这四种状态就是两个层之间的契约，且只有这一份副本。
 */
export type ActivityState =
  /** 正在进行中。 */
  | "running"
  /** 等待读者（一张 `ask_user` 卡片、一次确认）。 */
  | "awaiting"
  /** 以失败告终。 */
  | "error"
  /** 已完成，或从未开始。 */
  | "done";
