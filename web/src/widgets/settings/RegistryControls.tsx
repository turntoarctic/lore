import Tooltip from "@/core/ui/Tooltip";
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Pencil, PlugZap, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { apiFetch, apiUrl } from "@/utils/api";
import type { Discovery } from "@/utils/provider-registry";
import { useOutsideClick } from "@/hooks/use-outside-click";
import type { ProviderProbeInput } from "./ProviderModelDiscovery";
import { inputClass, subPanelClass } from "./shared";

// 这些按钮此前只有悬停填充色，按下时毫无反馈，页面像一块块死物。
// 现在每个变体在按下时都会动一下，并显示真实的焦点环。禁用的按钮
// 保留指针事件 —— 其中一些通过 `title` 解释自己被禁用的原因。
const registryButtonBase =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 text-[13px] font-medium outline-none transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] disabled:opacity-40 disabled:active:scale-100";
export const registryButton =
  `${registryButtonBase} border-[var(--border)] hover:border-[color-mix(in_srgb,var(--foreground)_20%,var(--border))] hover:bg-[var(--accent)] disabled:hover:border-[var(--border)] disabled:hover:bg-transparent`;
/** 破坏性操作：在你真正伸手之前保持中性观感。 */
export const registryDanger =
  `${registryButtonBase} border-[var(--border)] text-[var(--muted-foreground)] hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:hover:border-[var(--border)] disabled:hover:bg-transparent disabled:hover:text-[var(--muted-foreground)] dark:hover:border-red-900 dark:hover:bg-red-950 dark:hover:text-red-400`;
export const registryPrimary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[var(--foreground)] px-4 text-[13px] font-medium text-[var(--background)] outline-none transition-[background-color,box-shadow,transform] duration-150 hover:bg-[color-mix(in_srgb,var(--foreground)_86%,var(--background))] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] disabled:opacity-40 disabled:hover:bg-[var(--foreground)] disabled:active:scale-100";

export function EditableRegistryName({
  name,
  onChange,
  label,
}: {
  name: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <input
        autoFocus
        aria-label={label}
        className={inputClass}
        value={name}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") setEditing(false);
        }}
      />
    );
  return (
    <div className="flex min-w-0 items-center gap-2">
      <h3
        className="min-w-0 break-all text-[18px] font-semibold tracking-tight"
        onDoubleClick={() => {
          setEditing(true);
        }}
      >
        {name}
      </h3>
      <Tooltip label={label} side="top">
        <button
          type="button"
          aria-label={label}
          onClick={() => {
            setEditing(true);
          }}
          className="shrink-0 rounded-md p-2 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
        >
          <Pencil size={14} />
        </button>
      </Tooltip>
    </div>
  );
}

const PROBE_MESSAGES: Record<string, string> = {
  connected: "Provider connected",
  auth_error:
    "The provider rejected these credentials. Check the API key and its permissions.",
  unavailable:
    "This provider does not expose a model list. Its connection can be verified when you test a model or search configuration.",
  rate_limited: "The provider is rate limiting requests. Try again later.",
  timeout:
    "The connection timed out. Check the address and network, then try again.",
  unreachable: "Could not reach the provider. Check the address and network.",
  invalid_url: "Enter a valid HTTP or HTTPS provider address.",
  http_error:
    "The provider returned an error. Check the address or try again later.",
  json_forbidden:
    "SearXNG rejected the JSON search request. Enable json in search.formats in its settings.yml and check access rules.",
  invalid_response:
    "The search endpoint returned an invalid response. Check that the address serves the SearXNG JSON search API.",
};

function usesLoopbackAddress(address: string): boolean {
  try {
    const host = new URL(address.includes("://") ? address : `http://${address}`).hostname;
    return host === "localhost" || host.startsWith("127.") || host === "[::1]";
  } catch {
    return false;
  }
}
const CATEGORIES = [
  "Language models",
  "Embedding models",
  "Search",
  "Voice",
  "Multimodal generation",
];
const CATEGORY_KEYS = ["llm", "embedding", "search", "voice", "generation"];

export function RegistryProbe({
  input,
  discovery,
  onResult,
  listing = false,
  automatic = false,
  hints = [],
  showCapabilities = true,
}: {
  input: ProviderProbeInput;
  discovery?: Discovery;
  onResult: (result: Discovery) => void;
  listing?: boolean;
  automatic?: boolean;
  hints?: string[];
  showCapabilities?: boolean;
}) {
  // 凭据只是内存中的请求签名，永远不会被渲染或持久化。
  return (
    <ProbeForm
      key={JSON.stringify(input)}
      input={input}
      discovery={discovery}
      onResult={onResult}
      listing={listing}
      automatic={automatic}
      hints={hints}
      showCapabilities={showCapabilities}
    />
  );
}
function ProbeForm({
  input,
  discovery,
  onResult,
  listing,
  automatic,
  hints,
  showCapabilities,
}: {
  input: ProviderProbeInput;
  discovery?: Discovery;
  onResult: (result: Discovery) => void;
  listing: boolean;
  automatic: boolean;
  hints: string[];
  showCapabilities: boolean;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState(discovery);
  const [pending, setPending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);
  const probe = useCallback(async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    const timeout = setTimeout(() => request.abort(), 35000);
    try {
      const response = await apiFetch(apiUrl("/api/settings/test-provider"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: request.signal,
      });
      const payload = await response.json();
      if (request.signal.aborted) return;
      const next: Discovery = response.ok
        ? { ...payload, checked_at: new Date().toISOString() }
        : { status: "http_error", models: [] };
      setResult(next);
      onResult(next);
    } catch {
      if (controller.current === request) {
        const failed: Discovery = { status: request.signal.aborted ? "timeout" : "unreachable", models: [], checked_at: new Date().toISOString() };
        setResult(failed);
        onResult(failed);
      }
    } finally {
      clearTimeout(timeout);
      if (controller.current === request) setPending(false);
    }
  }, [input, onResult]);
  useEffect(() => {
    // 键控表单会在凭据/URL/协议变化时重置。等待输入稳定后再探测；
    // 缓存结果与失败状态保持手动重试由用户掌控。
    if (!automatic || discovery) return;
    const timer = setTimeout(() => { void probe(); }, 1200);
    return () => clearTimeout(timer);
  }, [automatic, discovery, probe]);
  return (
    <section className={`space-y-3 p-4 ${subPanelClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">
            {t(listing ? "Provider model list" : "Provider connection")}
          </p>
          <p className="mt-1 text-[13px] text-[var(--muted-foreground)]">
            {t(
              listing
                ? "Choose a listed model or enter any model ID below."
                : "Check access and discover the services this provider offers.",
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => void probe()}
          className={registryButton}
        >
          {pending ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <PlugZap size={14} />
          )}{" "}
          {t(
            pending ? "Testing…" : listing ? "Get model list" : "Test provider",
          )}
        </button>
      </div>
      {result && (
        <div
          role="status"
          className={`text-[13px] leading-relaxed ${result.status === "connected" ? "text-emerald-700 dark:text-emerald-400" : "text-[var(--muted-foreground)]"}`}
        >
          {t(result.status === "connected" && input.service !== "search" ? "settings.providerServices.catalogListed" : PROBE_MESSAGES[result.status] || PROBE_MESSAGES.http_error)}
          {result.warning === "partial_models" && <p className="mt-2">{t("settings.providerServices.partial")}</p>}
          {result.http_status != null && ` · HTTP ${result.http_status}`}
          {result.warning === "empty_results" && (
            <p className="mt-2">
              {t("The search API is reachable but returned no results. Check the enabled engines and their network access.")}
            </p>
          )}
          {input.binding === "searxng" && result.status !== "connected" && usesLoopbackAddress(input.base_url) && (
            <p className="mt-2">
              {t("This test runs from the Lore backend. In Docker, localhost points to the Lore container. Use a shared-network service name and container port, or host.docker.internal and the published host port.")}
            </p>
          )}
          {result.status === "connected" &&
            input.service !== "search" &&
            ` · ${t("{{count}} models available", { count: result.models.length })}`}
        </div>
      )}
      {!listing && showCapabilities && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CATEGORIES.map((label, i) => {
              const evidence = result?.capabilities?.find(
                (c) => c.category === CATEGORY_KEYS[i],
              );
              const status =
                evidence?.evidence === "metadata"
                  ? "Detected"
                  : evidence || hints.includes(CATEGORY_KEYS[i])
                    ? "Provider supports"
                    : "Unknown";
              return (
                <div
                  key={label}
                  className="rounded-lg border border-[color-mix(in_srgb,var(--border)_70%,transparent)] bg-[var(--background)] px-3 py-2"
                >
                  <p className="text-[13px] font-medium">{t(label)}</p>
                  <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
                    {t(status)}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--muted-foreground)]">
            {t(
              "Detected describes model modalities, not API compatibility. Provider support indicates an available integration; test a specific model to verify your account access.",
            )}
          </p>
        </>
      )}
    </section>
  );
}
export function RegistryField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium">
        {label}
      </label>
      <input
        id={id}
        type={type}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={inputClass}
      />
    </div>
  );
}

/**
 * 模型 ID 字段，把供应商列出的模型作为建议提供。
 *
 * 它以前是带 datalist 的原生输入框，弹层交给了浏览器 —— 而浏览器会
 * 一次性画出所有选项。一个列出三十个模型的供应商，其列表从页头一直
 * 覆盖到页脚，而且用的是浏览器的样式而非我们的。datalist 弹层完全不
 * 接受 CSS，所以要限制它的高度就得自己接管这个列表。
 *
 * 字段保持自由文本：供应商未列出的模型仍然是用户可能需要手动输入的
 * 模型，因此建议会随输入收窄，没有匹配时干脆保持关闭 —— 输入未列出
 * 的 ID 是这个字段正常工作的表现，而不是要报告的错误。
 */
export function RegistryModelIdField({
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  required = false,
  invalid = false,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useOutsideClick(box, open, () => setOpen(false));

  // 若当前值*恰好是*某个选项，则保留完整列表：把它收窄到字段已经持有
  // 的那一个选项，会把"给我看所有模型"变成"给我看我已选的那一个"。
  const query = value.trim().toLowerCase();
  const matches =
    !query || options.some((option) => option.toLowerCase() === query)
      ? options
      : options.filter((option) => option.toLowerCase().includes(query));
  const visible = open && matches.length > 0;

  useEffect(() => {
    if (!visible) return;
    listRef.current
      ?.querySelector('[data-active="true"]')
      // 可选调用，与其他地方一致：没有该方法的环境（jsdom）没有可滚动
      // 的内容，键盘导航不能依赖它。
      ?.scrollIntoView?.({ block: "nearest" });
  }, [visible, active]);

  const pick = (option: string) => {
    onChange(option);
    setActive(-1);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (!open) return;
      // 刻意就地拦截：列表展开时的 Escape 表示"关闭列表"，
      // 而不是让更上层的监听者理解成"离开编辑器"。
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!matches.length) return;
      // 否则光标会跳到正在输入的 ID 的两端之一。
      event.preventDefault();
      if (!visible) {
        setActive(event.key === "ArrowDown" ? 0 : matches.length - 1);
        setOpen(true);
        return;
      }
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => {
        const next = current + step;
        if (next < 0) return matches.length - 1;
        return next >= matches.length ? 0 : next;
      });
      return;
    }
    if (event.key === "Enter" && visible && active >= 0) {
      event.preventDefault();
      pick(matches[active]);
    }
  };

  return (
    <div ref={box} className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium">
        {label}
        {required && (
          <span aria-hidden className="ml-0.5 text-[var(--muted-foreground)]">
            *
          </span>
        )}
      </label>
      <div className="relative">
        <input
          id={id}
          role="combobox"
          aria-label={label}
          aria-expanded={visible}
          aria-controls={`${id}-listbox`}
          aria-autocomplete="list"
          aria-activedescendant={
            visible && active >= 0 ? `${id}-option-${active}` : undefined
          }
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          required={required}
          disabled={disabled}
          className={`${inputClass} pr-9 font-mono placeholder:font-sans`}
          value={value}
          placeholder={placeholder}
          onChange={(event) => {
            onChange(event.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {options.length > 0 && !disabled && (
          <button
            type="button"
            aria-label={t("Show listed models")}
            // 不作为 tab 停靠点：键盘已经可以从字段本身打开列表，
            // 这个按钮只会成为通往下一个字段途中绕去同一处的第二条路。
            tabIndex={-1}
            onClick={() => {
              setActive(-1);
              setOpen((current) => !current);
            }}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
          >
            <ChevronDown
              size={15}
              className={`transition-transform ${visible ? "rotate-180" : ""}`}
            />
          </button>
        )}
        {visible && (
          <div
            ref={listRef}
            id={`${id}-listbox`}
            role="listbox"
            aria-label={label}
            // 显示七行再加第八行的一条边，然后出现滚动条。限制高度的意义：
            // 列表是页面上的一个控件，而不是盖在页面上的第二页 —— 被裁剪
            // 的那一行也在暗示它可以滚动。
            className="absolute inset-x-0 top-full z-40 mt-1 max-h-[248px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--popover)] py-1 shadow-lg"
          >
            {matches.map((option, index) => (
              <button
                key={option}
                type="button"
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={option === value}
                data-active={index === active ? "true" : undefined}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option)}
                // 用页面自身的字体，而不是字段的等宽字体：被它替代的弹层
                // 是浏览器按 UI 字体绘制的，一列名称用界面字体阅读比一列
                // 打字机文本更舒服。字段本身保持等宽，因为 ID 是逐字符
                // 编辑的。
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] leading-5 transition-colors ${
                  index === active
                    ? "bg-[var(--accent)]"
                    : "hover:bg-[var(--accent)]"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{option}</span>
                {option === value && <Check size={13} className="shrink-0" />}
              </button>
            ))}
          </div>
        )}
      </div>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="text-[13px] text-red-600">
          {t("Model ID is required.")}
        </p>
      )}
    </div>
  );
}
