/**
 * 把文本放进剪贴板的一种方式，以及得知它失败的一种方式。
 *
 * 两个事实让这个模块值得单独存在。
 *
 * 异步 Clipboard API 在非安全上下文中不存在，而普通 http 源是运行 Lore 的
 * 常见方式而非例外：启动器把 web 应用绑定到 `0.0.0.0` 却打印 `localhost`
 * URL，因此任何从局域网内另一台机器打开同一实例的人都会得到
 * `http://<lan-ip>:3782`——在那里 `navigator.clipboard` 是 `undefined`，
 * 碰 `.writeText` 会同步抛出 `TypeError`。`document.execCommand("copy")`
 * 在那里仍然可用，这正是保留这个已弃用调用的全部理由。
 *
 * 而且 `writeText` 会因与调用方毫无关系的缘故而 reject——文档失去焦点、
 * 权限被拒绝。调用方过去把这些 rejection 吞掉，旁边却显示着"已复制"
 * 的对勾。
 *
 * 所以这里的契约是：**文本没有到达剪贴板时就会 reject。**想保持安静的
 * 调用方可以捕获；而向用户宣称成功的调用方，不能在没成功的情况下宣称。
 */

/**
 * Clipboard API 之前的路径：把文本放进一个屏幕外的输入域，选中它，
 * 让浏览器复制该选区。
 *
 * 它必须保持同步。`execCommand` 只在用户点击带来的激活（user activation）
 * 仍然有效时才被允许，而在它之前放一个 `await` 可能消耗掉这次激活——
 * 这就是为什么 {@link copyText} 在 await 任何东西*之前*就决定是否尝试
 * 异步 API。
 */
function copyViaSelection(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;

  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  // 在屏幕外，但仍参与布局：`display:none` 或 `visibility:hidden` 的元素
  // 无法持有选区，复制就会悄无声息地"成功"复制了空内容。
  field.style.position = "fixed";
  field.style.top = "0";
  field.style.left = "-9999px";
  field.style.opacity = "0";
  field.style.pointerEvents = "none";

  const previouslyFocused = document.activeElement;
  document.body.appendChild(field);
  try {
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    // 用鸭子类型而不是 `instanceof HTMLElement`：这个检查在 `finally`
    // 里运行，引用一个可能不存在的全局会把真实结果替换成 ReferenceError。
    const focus = (previouslyFocused as { focus?: () => void } | null)?.focus;
    if (typeof focus === "function") focus.call(previouslyFocused);
  }
}

/**
 * 复制 `text`，失败时 reject 并说明原因。
 *
 * 要在用户点击的事件处理器内部调用它——两条路径都依赖那次点击的
 * 用户激活。
 */
export async function copyText(text: string): Promise<void> {
  if (!text.trim()) throw new Error("There is nothing to copy.");

  // 刻意在第一个 `await` 之前决定——见 `copyViaSelection`。
  const asyncApiAvailable =
    typeof navigator !== "undefined" &&
    Boolean(navigator.clipboard) &&
    typeof window !== "undefined" &&
    window.isSecureContext;

  if (asyncApiAvailable) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 失去焦点、权限被拒，或策略阻止。选区路径有时仍然可用，
      // 所以放弃前值得一试。
    }
  }

  if (!copyViaSelection(text)) {
    throw new Error("The clipboard is not available in this browser.");
  }
}
