/**
 * 书籍 API 失败，以读者的语言呈现。
 *
 * 服务端的 `detail.message` 是写给看日志的人的英文散文，直接把它塞进 toast
 * 会在中文界面中间插入一句英文——而且在修订冲突的场景下，那句话还带有
 * 误导性（在一本只有一个读者的书上提示"另一位协作者"）。错误码才是契约中
 * 稳定的部分，所以措辞放在这里。
 */

import type { TFunction } from "i18next";
import { BookApiError } from "@/utils/book-api";

type Translate = TFunction;

const CODE_MESSAGES: Record<string, string> = {
  book_revision_conflict:
    "This book changed while you were working on it. The latest version is loaded — try again.",
  book_revision_required: "Refresh this shared book before editing it.",
  book_paused: "Generation is paused. Continue generating, then try again.",
};

/** 书籍操作失败时展示的消息。 */
export function bookErrorMessage(error: unknown, t: Translate): string {
  if (error instanceof BookApiError && error.code) {
    const known = CODE_MESSAGES[error.code];
    if (known) return t(known);
  }
  return error instanceof Error ? error.message : String(error);
}

/** 本模块有对应措辞的错误码——导出供测试断言使用。 */
export const KNOWN_BOOK_ERROR_CODES = Object.keys(CODE_MESSAGES);
