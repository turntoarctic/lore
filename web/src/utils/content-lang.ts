/**
 * 把回复语言代码映射到用于助手消息内容的 HTML ``lang`` 值。
 * 只有 CJK 回复语言获得显式标签：``tailwind.config.js`` 中的共享字体栈
 * 刻意以简体中文字体打头，因此 ``ja``/``ko``/``zh-tw`` 回复在它下面渲染会
 * 捡到简体字形（SimSun 甚至会替假名作答）。固定文种/地区可以让
 * ``globals.css`` 中的 ``:lang()`` 字体栈把地区正确的字体排在前面，
 * 而 ``zh``/``en`` 保持默认字体栈。其余情况返回 ``undefined``，
 * 让应用外壳自己的 ``lang`` 继续生效。
 */
export function contentLang(
  language: string | undefined,
): string | undefined {
  const code = language?.trim().toLowerCase().replaceAll("_", "-");
  if (!code) return undefined;
  if (code === "ja" || code === "jp" || code.startsWith("ja-")) return "ja";
  if (code === "ko" || code === "kr" || code.startsWith("ko-")) return "ko";
  if (
    code === "zh-tw" ||
    code === "zh-hant" ||
    code === "zh-hk" ||
    code === "zh-mo" ||
    code.startsWith("zh-hant-") ||
    code.startsWith("zh-tw-")
  ) {
    return "zh-Hant";
  }
  if (code === "zh" || code.startsWith("zh-")) return "zh-Hans";
  return undefined;
}
