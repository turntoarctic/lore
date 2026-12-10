/** 先读取 RFC 5987 的 filename，以保留非 ASCII 名称。 */
export function filenameFromDisposition(
  header: string | null,
  fallback = "export",
): string {
  if (!header) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      // 百分号编码格式错误——回退到普通形式。
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || fallback;
}
