import { COMMAND_CONFIRMATION_FAILED } from "@/modules/chat/transport/command-delivery";
import { useCallback, useState } from "react";

export interface UserReplyPayload {
  text?: string;
  answers?: Array<{ questionId: string; text: string }>;
}

/** 宿主如何处理卡片的答案，以及答案是否成功送达。 */
export type SubmitUserReply = (
  payload: UserReplyPayload,
) => void | boolean | Promise<void | boolean>;

/**
 * 发送卡片的答案，并得知答案是否到达了正在等待它们的轮次。
 *
 * 问题卡片的生命周期长于提出它的轮次——后端重启会丢弃等待者，
 * 而卡片仍完整可交互地留在屏幕上——因此"发送"只是一个可能落空的声明。
 * 一旦落空，卡片必须重新打开：不可能成功的提交不能看起来像仍在进行中。
 *
 * 两个问题卡片都实现同样的三态流程，因此这段逻辑放在这里而不是重复两份。
 */
export function useCardSubmission(onSubmit: SubmitUserReply, rejectionKey?: string, acknowledgementKey?: string) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);
  const [submittedAfterRejection, setSubmittedAfterRejection] = useState<string>();
  const [submittedAfterAcknowledgement, setSubmittedAfterAcknowledgement] = useState<string>();

  const submit = useCallback(
    async (payload: UserReplyPayload) => {
      setSending(true);
      setFailed(false);
      setFailureMessage(null);
      setSubmittedAfterRejection(rejectionKey);
      setSubmittedAfterAcknowledgement(acknowledgementKey);
      let accepted: void | boolean;
      try {
        accepted = await onSubmit(payload);
      } catch {
        setFailureMessage(COMMAND_CONFIRMATION_FAILED);
        accepted = false;
      }
      // ``undefined`` 表示宿主不报告结果；只有显式的 ``false`` 才会重新打开
      // 卡片。已选答案保留在调用方的状态中，因此重试只需点击一次。
      if (accepted === false) {
        setSending(false);
        setFailed(true);
      }
    },
    [onSubmit, rejectionKey, acknowledgementKey],
  );

  // 已送达的轮次仍可能在服务端拒绝其答案契约。
  // 比较持久化的事件标识而非副本：相同的重试每次都必须重新打开
  // 已有的编辑器，且不清除学习者的答案。
  const rejected = Boolean(rejectionKey && rejectionKey !== submittedAfterRejection);
  const acknowledged = acknowledgementKey !== submittedAfterAcknowledgement;
  return { sending: sending && !rejected && !acknowledged, failed: (failed && !acknowledged) || rejected, failureMessage, submit };
}
