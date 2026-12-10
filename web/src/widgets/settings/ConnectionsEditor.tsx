import { useMemo, useState } from "react";
import Link from "@/router/link";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import ProviderIcon from "@/widgets/common/ProviderIcon";
import { ProviderModelDiscovery } from "./ProviderModelDiscovery";
import {
  CONNECTABLE_SERVICES,
  type CatalogConnection,
  type ConnectionTarget,
  type ServiceName,
  useSettings,
} from "@/modules/settings/store/SettingsStore";
import { inputClass, selectClass, selectOptionClass } from "./shared";

/**
 * 连接 —— 凭据层。
 *
 * Lore 中每个模型服务都保存自己的配置档案与自己的 key，当各服务的 key
 * 不同时这是合理的，但当它们相同时就很荒谬：一个 OpenRouter key 曾需要
 * 粘贴到五个页面里。连接就是那个 key，只需输入一次，并为每个能使用它的
 * 服务创建一个关联档案。
 *
 * 它有意设计为增量式的。关联会把凭据向下镜像到普通档案中（后端在保存时
 * 完成），因此关联档案的解析结果与手动输入的完全一致，每个服务页面照常
 * 工作。想要每个服务使用不同 key 的用户完全可以不创建连接。
 */

const SERVICE_LABEL: Record<ServiceName, { en: string; zh: string }> = {
  llm: { en: "LLM", zh: "LLM" },
  task: { en: "Task model", zh: "任务模型" },
  embedding: { en: "Embedding", zh: "嵌入模型" },
  search: { en: "Search", zh: "搜索" },
  tts: { en: "Text-to-Speech", zh: "语音合成" },
  stt: { en: "Speech-to-Text", zh: "语音识别" },
  imagegen: { en: "Image", zh: "文生图" },
  videogen: { en: "Video", zh: "文生视频" },
};

const SERVICE_HREF: Record<ServiceName, string> = {
  llm: "/settings/llm",
  task: "/settings/task-models",
  embedding: "/settings/embedding",
  search: "/settings/search",
  tts: "/settings/tts",
  stt: "/settings/stt",
  imagegen: "/settings/imagegen",
  videogen: "/settings/videogen",
};

type ServiceLink = { service: ServiceName; profileId: string };

/** 连接的服务徽章指向的位置：该服务的页面，打开在此连接所供料的档案上。 */
function serviceHref(link: ServiceLink): string {
  return `${SERVICE_HREF[link.service]}?profile=${encodeURIComponent(link.profileId)}`;
}

function maskedKey(value: string): string {
  const key = (value || "").trim();
  if (!key) return "";
  // 存储值从服务器返回时已被掩码为 "***"；其他任何内容都是用户本次
  // 会话中输入的 key。
  if (key === "***") return "••••••••";
  if (key.length <= 10) return `${key.slice(0, 2)}••••`;
  return `${key.slice(0, 5)}••••${key.slice(-4)}`;
}

export function ConnectionsEditor() {
  const { t, i18n } = useTranslation();
  const zh = i18n.language?.toLowerCase().startsWith("zh");
  const {
    draft,
    catalogEditable,
    settingsError,
    connectionTargets,
    connectionTarget,
    addConnection,
    updateConnectionField,
    removeConnection,
    linkConnectionToServices,
    setToast,
  } = useSettings();

  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const connections = draft.connections ?? [];

  // 每个连接当前供料哪些配置档案。档案 id 一并携带，使服务链接能直达
  // 那个具体档案 —— 配置了多个供应商的服务，否则会打开恰好被选中的那
  // 一个，而不是点击所指向的目标。
  const linkage = useMemo(() => {
    const map = new Map<string, ServiceLink[]>();
    for (const service of CONNECTABLE_SERVICES) {
      for (const profile of draft.services[service].profiles) {
        if (!profile.connection_id) continue;
        const list = map.get(profile.connection_id) ?? [];
        if (!list.some((item) => item.service === service)) {
          list.push({ service, profileId: profile.id });
        }
        map.set(profile.connection_id, list);
      }
    }
    return map;
  }, [draft]);

  // 以旧方式配置的服务 —— 带有自身凭据且背后没有连接的档案。这正是
  // 本页面存在的动机，因此以事实的形式展示出来，而非留作暗示。
  const standaloneServices = useMemo(
    () =>
      CONNECTABLE_SERVICES.filter((service) =>
        draft.services[service].profiles.some(
          (profile) => !profile.connection_id,
        ),
      ),
    [draft],
  );

  if (catalogEditable !== true) {
    // 与服务编辑器保持相同的形态：普通用户从模型网格进入本页，一个空
    // 面板会被理解为页面损坏而非权限边界。
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] px-5 py-10 text-center text-[13px] text-[var(--muted-foreground)]">
        {settingsError
          ? t(
              "Backend unreachable — model endpoints will appear once the connection is restored. See the banner above for details.",
            )
          : t(
              "Model endpoints are assigned by your administrator. You can still personalize theme and language here.",
            )}
      </div>
    );
  }

  const label = (service: ServiceName) => t(SERVICE_LABEL[service].en);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-[12px] text-[var(--muted-foreground)]">
          {connections.length > 0
            ? t("{{count}} connection", { count: connections.length })
            : t("No connections yet.")}
        </p>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("Add connection")}
          </button>
        )}
      </div>

      {adding && (
        <AddConnectionPanel
          targets={connectionTargets}
          onCancel={() => setAdding(false)}
          onCreate={(input, services) => {
            const connection = addConnection(input);
            const { created, activated } = linkConnectionToServices(
              connection,
              services,
            );
            setAdding(false);
            // 行内已经列出它供料哪些服务，因此 toast 只说明在这里看不到的
            // 一件事：哪些已有选择被保留未动。
            const kept = created.filter(
              (service) => !activated.includes(service),
            );
            setToast(
              created.length === 0
                ? t("Connection added.")
                : kept.length === 0
                  ? t("Configured {{count}} services and made them active.", {
                      count: created.length,
                    })
                  : t(
                      "Configured {{count}} services — {{kept}} kept your existing choice.",
                      {
                        count: created.length,
                        kept: kept.map(label).join(zh ? "、" : ", "),
                      },
                    ),
            );
          }}
        />
      )}

      {connections.length === 0 && !adding && (
        <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-5">
          <p className="text-[13px] text-[var(--foreground)]">
            {t(
              "A connection holds one vendor credential and supplies every model service that can use it.",
            )}
          </p>
          {standaloneServices.length > 0 && (
            <p className="mt-2 text-[12px] leading-relaxed text-[var(--muted-foreground)]">
              {t(
                "Credentials are currently entered separately for {{services}}.",
                {
                  services: standaloneServices
                    .map(label)
                    .join(zh ? "、" : ", "),
                },
              )}
            </p>
          )}
        </div>
      )}

      {connections.length > 0 && (
        <div className="border-t border-[var(--border)]/60">
          {connections.map((connection, index) => (
            <ConnectionRow
              key={connection.id}
              connection={connection}
              target={connectionTarget(connection.provider)}
              linked={linkage.get(connection.id) ?? []}
              first={index === 0}
              editing={editingId === connection.id}
              confirmingDelete={confirmDeleteId === connection.id}
              label={label}
              onEdit={() =>
                setEditingId(editingId === connection.id ? null : connection.id)
              }
              onField={(field, value) =>
                updateConnectionField(connection.id, field, value)
              }
              onLink={(service, model) => {
                const { activated } = linkConnectionToServices(connection, [
                  { service, model },
                ]);
                setToast(
                  activated.includes(service)
                    ? t("{{service}} now uses {{name}}.", {
                        service: label(service),
                        name: connection.name,
                      })
                    : t(
                        "Added a {{service}} profile — switch to it on its own page.",
                        { service: label(service) },
                      ),
                );
              }}
              onAskDelete={() =>
                setConfirmDeleteId(
                  confirmDeleteId === connection.id ? null : connection.id,
                )
              }
              onDelete={() => {
                removeConnection(connection.id);
                setConfirmDeleteId(null);
                setEditingId(null);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ConnectionRow({
  connection,
  target,
  linked,
  first,
  editing,
  confirmingDelete,
  label,
  onEdit,
  onField,
  onLink,
  onAskDelete,
  onDelete,
}: {
  connection: CatalogConnection;
  target: ConnectionTarget | null;
  linked: ServiceLink[];
  first: boolean;
  editing: boolean;
  confirmingDelete: boolean;
  label: (service: ServiceName) => string;
  onEdit: () => void;
  onField: (field: keyof CatalogConnection, value: string) => void;
  onLink: (service: ServiceName, model: string) => void;
  onAskDelete: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [showKey, setShowKey] = useState(false);

  const available = CONNECTABLE_SERVICES.filter(
    (service) =>
      target?.services[service] &&
      !linked.some((item) => item.service === service),
  );

  return (
    <div className={first ? "" : "border-t border-[var(--border)]/50"}>
      <div className="flex items-start gap-3 py-3.5">
        <ProviderIcon
          provider={connection.provider}
          size={18}
          className="mt-0.5 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[13px] font-medium text-[var(--foreground)]">
              {connection.name}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
              {maskedKey(connection.api_key) || t("No key")}
            </span>
          </div>
          {/* 它供料的每个服务都是一条入口，而不只是标签：链接会在本连接
              自身的档案上打开该服务。 */}
          <div className="mt-1 flex flex-wrap items-center text-[11px] leading-relaxed text-[var(--muted-foreground)]">
            {linked.length > 0
              ? linked.map((link, index) => (
                  <span key={link.service} className="inline-flex items-center">
                    {index > 0 && <span className="px-1.5 opacity-50">·</span>}
                    <Link
                      href={serviceHref(link)}
                      className="inline-flex items-center gap-0.5 underline-offset-2 transition-colors hover:text-[var(--foreground)] hover:underline"
                    >
                      {label(link.service)}
                      <ArrowUpRight className="h-2.5 w-2.5" />
                    </Link>
                  </span>
                ))
              : t("Not supplying any service yet")}
          </div>
          {available.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {available.map((service) => (
                <button
                  key={service}
                  type="button"
                  onClick={() =>
                    onLink(
                      service,
                      target?.services[service]?.default_model ?? "",
                    )
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border)] px-2 text-[11px] text-[var(--muted-foreground)] transition-colors hover:border-[var(--ring)] hover:text-[var(--foreground)]"
                >
                  <Plus className="h-3 w-3" />
                  {label(service)}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md px-2 py-1 text-[11px] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
          >
            {editing ? t("Done") : t("Edit")}
          </button>
          <button
            type="button"
            onClick={onAskDelete}
            aria-label={t("Delete")}
            className="rounded-md p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-red-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {confirmingDelete && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--muted)]/25 px-4 py-3">
          <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
            {linked.length > 0
              ? t(
                  "Profiles it supplies keep their current credentials but stop following this connection.",
                )
              : t("Nothing is using this connection.")}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onAskDelete}
              className="h-7 rounded-md px-2.5 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="h-7 rounded-md bg-red-500/10 px-2.5 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-500/15 dark:text-red-400"
            >
              {t("Delete")}
            </button>
          </div>
        </div>
      )}

      {editing && (
        <div className="grid gap-3 border-t border-[var(--border)] bg-[var(--muted)]/15 px-4 py-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 text-[12px] text-[var(--muted-foreground)]">
              {t("Name")}
            </div>
            <input
              className={inputClass}
              aria-label={t("Name")}
              value={connection.name}
              onChange={(event) => onField("name", event.target.value)}
            />
          </div>
          <div>
            <div className="mb-1.5 text-[12px] text-[var(--muted-foreground)]">
              {t("Base URL")}
            </div>
            <input
              className={inputClass}
              aria-label={t("Base URL")}
              value={connection.base_url}
              placeholder={target?.default_base_url || "https://…/v1"}
              onChange={(event) => onField("base_url", event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <div className="mb-1.5 text-[12px] text-[var(--muted-foreground)]">
              {t("API Key")}
            </div>
            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                autoComplete="new-password"
                spellCheck={false}
                className={`${inputClass} pr-10 font-mono`}
                aria-label={t("API Key")}
                value={connection.api_key}
                onChange={(event) => onField("api_key", event.target.value)}
                placeholder="sk-..."
              />
              <button
                type="button"
                onClick={() => setShowKey((value) => !value)}
                aria-label={showKey ? t("Hide API key") : t("Show API key")}
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              >
                {showKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              {t(
                "Saving pushes these values into every profile this connection supplies.",
              )}
            </p>
          </div>
          <div className="sm:col-span-2">
            <ProviderModelDiscovery
              input={{
                binding: target?.services.llm?.provider || connection.provider,
                base_url:
                  connection.base_url ||
                  target?.services.llm?.base_url ||
                  target?.default_base_url ||
                  "",
                api_key: connection.api_key,
                connection_id: connection.id,
                extra_headers: connection.extra_headers,
                api_version: connection.api_version,
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function AddConnectionPanel({
  targets,
  onCancel,
  onCreate,
}: {
  targets: ConnectionTarget[];
  onCancel: () => void;
  onCreate: (
    input: {
      provider: string;
      name: string;
      api_key: string;
      base_url: string;
    },
    services: { service: ServiceName; model: string }[],
  ) => void;
}) {
  const { t } = useTranslation();
  const [provider, setProvider] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selected, setSelected] = useState<Set<ServiceName>>(new Set());
  const [llmModel, setLlmModel] = useState("");

  const target = targets.find((item) => item.provider === provider) ?? null;
  const supported = CONNECTABLE_SERVICES.filter(
    (service) => target?.services[service],
  );

  const label = (service: ServiceName) => t(SERVICE_LABEL[service].en);

  const choose = (next: string) => {
    setProvider(next);
    setLlmModel("");
    const spec = targets.find((item) => item.provider === next);
    // 供应商能提供的所有服务默认全部勾选：核心意义就是一把 key 配置全部，
    // 取消勾选总比逐个寻找要省事。
    setSelected(
      new Set(
        CONNECTABLE_SERVICES.filter((service) => spec?.services[service]),
      ),
    );
  };

  const toggle = (service: ServiceName) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(service)) next.delete(service);
      else next.add(service);
      return next;
    });
  };

  const canSubmit = Boolean(provider) && selected.size > 0;

  return (
    <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--muted)]/15 px-4 py-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 text-[12px] text-[var(--muted-foreground)]">
            {t("Provider")}
          </div>
          <div className="relative">
            {provider && (
              <ProviderIcon
                provider={provider}
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              />
            )}
            <select
              className={`${selectClass} ${provider ? "pl-9" : ""}`}
              aria-label={t("Provider")}
              value={provider}
              onChange={(event) => choose(event.target.value)}
            >
              <option className={selectOptionClass} value="">
                {t("Select provider...")}
              </option>
              {targets.map((item) => (
                <option
                  className={selectOptionClass}
                  key={item.provider}
                  value={item.provider}
                >
                  {item.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[12px] text-[var(--muted-foreground)]">
            {t("Base URL")}
          </div>
          <input
            className={inputClass}
            aria-label={t("Base URL")}
            value={baseUrl}
            placeholder={target?.default_base_url || "https://…/v1"}
            onChange={(event) => setBaseUrl(event.target.value)}
          />
          <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
            {t("Leave blank to use each service's official endpoint.")}
          </p>
        </div>
        <div className="sm:col-span-2">
          <div className="mb-1.5 text-[12px] text-[var(--muted-foreground)]">
            {t("API Key")}
          </div>
          <div className="relative">
            <input
              type={showKey ? "text" : "password"}
              autoComplete="new-password"
              spellCheck={false}
              className={`${inputClass} pr-10 font-mono`}
              aria-label={t("API Key")}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="sk-..."
            />
            <button
              type="button"
              onClick={() => setShowKey((value) => !value)}
              aria-label={showKey ? t("Hide API key") : t("Show API key")}
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              {showKey ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {target && (
        <div className="mt-4">
          <ProviderModelDiscovery
            input={{
              binding: target.services.llm?.provider || provider,
              base_url:
                baseUrl.trim() ||
                target.services.llm?.base_url ||
                target.default_base_url,
              api_key: apiKey,
            }}
            onPick={target.services.llm ? setLlmModel : undefined}
          />
        </div>
      )}

      {target && (
        <div className="mt-4">
          <div className="mb-2 text-[12px] text-[var(--muted-foreground)]">
            {t("Configure these services")}
          </div>
          <div className="overflow-hidden rounded-lg border border-[var(--border)]">
            {supported.map((service, index) => {
              const spec = target.services[service]!;
              const checked = selected.has(service);
              return (
                <div
                  key={service}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 ${
                    index === 0 ? "" : "border-t border-[var(--border)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggle(service)}
                    aria-pressed={checked}
                    aria-label={label(service)}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      checked
                        ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]"
                        : "border-[var(--border)]"
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </button>
                  <span className="w-24 shrink-0 text-[12.5px] text-[var(--foreground)]">
                    {label(service)}
                  </span>
                  {service === "llm" ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        aria-label={t("Model ID")}
                        className={`${inputClass} h-8 min-w-0 flex-1 py-0 font-mono text-[12px]`}
                        value={llmModel}
                        placeholder={t("Model ID")}
                        onChange={(event) => setLlmModel(event.target.value)}
                      />
                    </div>
                  ) : (
                    <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[var(--muted-foreground)]">
                      {spec.default_model || t("Set on its own page")}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {selected.has("llm") && !llmModel.trim() && (
            <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              {t(
                "No chat model picked yet — the profile is still created, pick one on the LLM page.",
              )}
            </p>
          )}
        </div>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
        >
          <X className="h-3.5 w-3.5" />
          {t("Cancel")}
        </button>
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() =>
            onCreate(
              {
                provider,
                name: target?.label ?? provider,
                api_key: apiKey,
                base_url: baseUrl,
              },
              [...selected].map((service) => ({
                service,
                model:
                  service === "llm"
                    ? llmModel.trim()
                    : (target?.services[service]?.default_model ?? ""),
              })),
            )
          }
          className="inline-flex h-8 items-center rounded-lg bg-[var(--foreground)] px-3.5 text-[12px] font-medium text-[var(--background)] transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {t("Add connection")}
        </button>
      </div>
    </div>
  );
}

export default ConnectionsEditor;
