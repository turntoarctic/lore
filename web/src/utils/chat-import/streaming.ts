/**
 * 底层文件读取辅助函数。Claude Code 的对话记录内联 base64 图片，
 * 可能达到数十 MB，因此我们绝不把整个文件当作一个字符串加载——
 * {@link iterLines} 会逐行流式读取。
 */

/** 逐行产出 blob 的文本内容（以换行分隔）。 */
export async function* iterLines(blob: Blob): AsyncGenerator<string> {
  const reader = blob.stream().getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl = buffer.indexOf("\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line) yield line;
        nl = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

/** 只读取文件的前 `maxBytes` 字节文本（扫描期廉价的偷看）。 */
export async function readHead(file: File, maxBytes: number): Promise<string> {
  return file.slice(0, maxBytes).text();
}

/** 解析换行分隔的 JSON，跳过空白或无法解析的行（例如头部读取截断的
 *  最后一行）。 */
export function parseJsonl(text: string): unknown[] {
  const out: unknown[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // 部分/损坏的行——跳过
    }
  }
  return out;
}
