import { useEffect, useState } from "react";

import { apiFetch, apiUrl } from "@/utils/api";
import {
  DEFAULT_MAX_ATTACHMENT_BYTES,
  DEFAULT_MAX_TOTAL_ATTACHMENT_BYTES,
} from "@/utils/doc-attachments";

/**
 * 运行时聊天附件限制。
 *
 * 上限保存在 `data/user/settings/system.json` 中（可在 /settings#attachments
 * 编辑），并由服务端对每条消息强制执行；输入框在客户端镜像这些限制，以便
 * 在无谓的上传发生之前就拒绝过大的选择。在请求完成之前使用默认值——它们与
 * 后端默认值一致，因此水合（hydrate）前选择的文件不会被比服务端更宽松的
 * 规则放行。
 */
export interface AttachmentLimits {
  /** 单文件上限，单位字节。 */
  maxFileBytes: number;
  /** 每条消息的总上限，单位字节。 */
  maxTotalBytes: number;
}

export const DEFAULT_ATTACHMENT_LIMITS: AttachmentLimits = {
  maxFileBytes: DEFAULT_MAX_ATTACHMENT_BYTES,
  maxTotalBytes: DEFAULT_MAX_TOTAL_ATTACHMENT_BYTES,
};

// 多个输入框（主页聊天、书本面板、测验追问、伙伴对话）会同时挂载；
// 共享一次请求，并在整个会话期间保留解析后的值。
// 管理员的修改会在下一次完整页面加载时生效，对于这种很少变动的策略来说
// 已经足够。
let cached: AttachmentLimits | null = null;
let inflight: Promise<AttachmentLimits> | null = null;

function loadAttachmentLimits(): Promise<AttachmentLimits> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = apiFetch(apiUrl("/api/settings/chat-attachments"))
      .then(async (response) => {
        if (!response.ok) return DEFAULT_ATTACHMENT_LIMITS;
        const data = (await response.json().catch(() => null)) as {
          effective?: { max_file_bytes?: number; max_total_bytes?: number };
        } | null;
        const fileBytes = Number(data?.effective?.max_file_bytes);
        const totalBytes = Number(data?.effective?.max_total_bytes);
        if (!Number.isFinite(fileBytes) || fileBytes <= 0) {
          return DEFAULT_ATTACHMENT_LIMITS;
        }
        cached = {
          maxFileBytes: fileBytes,
          maxTotalBytes:
            Number.isFinite(totalBytes) && totalBytes >= fileBytes
              ? totalBytes
              : fileBytes,
        };
        return cached;
      })
      .catch(() => DEFAULT_ATTACHMENT_LIMITS)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/**
 * 用于输入框门控的生效附件限制。先同步返回内置默认值，
 * 待后端策略到达后再重新渲染。
 */
export function useAttachmentLimits(): AttachmentLimits {
  const [limits, setLimits] = useState<AttachmentLimits>(
    () => cached ?? DEFAULT_ATTACHMENT_LIMITS,
  );

  useEffect(() => {
    if (cached) return;
    let alive = true;
    loadAttachmentLimits().then((value) => {
      if (alive) setLimits(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  return limits;
}
