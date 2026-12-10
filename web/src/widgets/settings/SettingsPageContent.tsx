import lazyComponent from "@/router/lazy-component";
import Link from "@/router/link";
import { useEffect } from "react";
import { useRouter } from "@/router/navigation";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/modules/settings/store/SettingsStore";
import { useSettingsAccess } from "@/modules/settings/navigation/SettingsAccessProvider";
import {
  resolveSettingsKey,
  settingsAnchorHref,
} from "@/modules/settings/navigation/settings-nav";
import {
  settingsPageFamily,
  visibleSettingsPages,
} from "@/modules/settings/navigation/settings-pages";

const loading = () => (
  <div
    className="min-h-48 animate-pulse rounded-xl bg-[var(--muted)]/30"
    aria-busy="true"
  />
);
const General = lazyComponent(() => import("./SettingsOverview"), { loading });
const Usage = lazyComponent(() => import("@/modules/settings/sections/UsageSettingsSection"), { loading });
const DataMigration = lazyComponent(() => import("@/modules/settings/sections/DataMigrationSettingsSection"), { loading });
const Status = lazyComponent(() => import("./SettingsRuntimePage"), { loading });
const Appearance = lazyComponent(
  () => import("@/modules/settings/sections/AppearanceSettingsSection"),
  {
    loading,
  },
);
const Network = lazyComponent(
  () => import("@/modules/settings/sections/NetworkSettingsSection"),
  {
    loading,
  },
);
const Workspace = lazyComponent(
  () => import("@/modules/settings/sections/WorkspaceSettingsSection"),
  {
    loading,
  },
);
const Knowledge = lazyComponent(
  () => import("@/modules/settings/sections/DocumentParsingSettingsSection"),
  { loading },
);
const Memory = lazyComponent(
  () => import("@/modules/settings/sections/MemorySettingsSection"),
  {
    loading,
  },
);
const About = lazyComponent(
  () => import("@/modules/settings/sections/AboutSettingsSection"),
  {
    loading,
  },
);
const Learner = lazyComponent(
  () => import("@/modules/settings/sections/LearnerProfileSettingsSection"),
  { loading },
);
const Guardian = lazyComponent(
  () => import("@/modules/settings/sections/GuardianSettingsSection"),
  {
    loading,
  },
);
const QuickSetup = lazyComponent(
  () => import("@/modules/settings/sections/models/QuickSetupSettingsSection"),
  { loading },
);
const Connections = lazyComponent(
  () =>
    import("@/modules/settings/sections/models/ConnectionsSettingsSection"),
  { loading },
);
const Llm = lazyComponent(
  () => import("@/modules/settings/sections/models/LlmSettingsSection"),
  {
    loading,
  },
);
const Task = lazyComponent(
  () => import("@/modules/settings/sections/models/TaskModelsSettingsSection"),
  { loading },
);
const Embedding = lazyComponent(
  () => import("@/modules/settings/sections/models/EmbeddingSettingsSection"),
  { loading },
);
const Search = lazyComponent(
  () => import("@/modules/settings/sections/models/SearchSettingsSection"),
  {
    loading,
  },
);
const Tts = lazyComponent(
  () => import("@/modules/settings/sections/models/TtsSettingsSection"),
  {
    loading,
  },
);
const Stt = lazyComponent(
  () => import("@/modules/settings/sections/models/SttSettingsSection"),
  {
    loading,
  },
);
const Image = lazyComponent(
  () => import("@/modules/settings/sections/models/ImageSettingsSection"),
  {
    loading,
  },
);
const Video = lazyComponent(
  () => import("@/modules/settings/sections/models/VideoSettingsSection"),
  {
    loading,
  },
);
const VideoLearning = lazyComponent(
  () => import("@/modules/settings/sections/VideoLearningSettingsSection"),
  { loading },
);
const Tools = lazyComponent(
  () => import("@/modules/settings/sections/ToolsSettingsSection"),
  {
    loading,
  },
);
const Capabilities = lazyComponent(
  () => import("@/modules/settings/sections/CapabilitiesSettingsSection"),
  { loading },
);
const Starters = lazyComponent(
  () => import("@/modules/settings/sections/StartersSettingsSection"),
  {
    loading,
  },
);
const Attachments = lazyComponent(
  () => import("@/modules/settings/sections/AttachmentsSettingsSection"),
  { loading },
);
const Agent = lazyComponent(
  () =>
    import("./SubagentSettingsEditor").then(
      (module) => module.SubagentSettingsEditor,
    ),
  { loading },
);

const Archive = lazyComponent(
  () => import("@/modules/settings/sections/ArchivedChatsSettingsSection"),
  {
    loading,
  },
);

const Voice = lazyComponent(
  () => import("@/modules/settings/sections/models/VoiceSettingsSection"),
  { loading },
);

const Multimodal = lazyComponent(
  () => import("@/modules/settings/sections/models/MultimodalSettingsSection"),
  { loading },
);

const PAGES: Record<string, React.ComponentType> = {
  "data-migration": DataMigration,
  voice: Voice,
  multimodal: Multimodal,
  archive: Archive,
  general: General,
  status: Status,
  usage: Usage,
  appearance: Appearance,
  network: Network,
  workspace: Workspace,
  knowledge: Knowledge,
  memory: Memory,
  about: About,
  "learner-profile": Learner,
  guardian: Guardian,
  "quick-setup": QuickSetup,
  connections: Connections,
  llm: Llm,
  "task-models": Task,
  embedding: Embedding,
  search: Search,
  tts: Tts,
  stt: Stt,
  imagegen: Image,
  videogen: Video,
  "video-learning": VideoLearning,
  tools: Tools,
  capabilities: Capabilities,
  starters: Starters,
  attachments: Attachments,
};
const AGENTS = {
  "agent-claude-code": "claude_code",
  "agent-codex": "codex",
  "agent-grok": "grok",
  "agent-antigravity": "antigravity",
  "agent-kimi": "kimi",
  "agent-opencode": "opencode",
  "agent-mimo": "mimo",
  "agent-hermes": "hermes",
  "agent-hermes-remote": "hermes_remote",
  "agent-openclaw": "openclaw",
  "agent-deepseek-harness": "deepseek_harness",
} as const;

export default function SettingsPageContent({ section }: { section: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const access = useSettingsAccess();
  const { settingsLoading, saving, applying } = useSettings();
  const key = resolveSettingsKey(section);
  const pages = visibleSettingsPages(access);
  const page = pages.find((item) => item.key === key);
  const family = settingsPageFamily(key).flatMap((member) =>
    pages.filter((item) => item.key === member),
  );
  useEffect(() => {
    if (key !== section)
      router.replace(settingsAnchorHref(key) + window.location.search, {
        scroll: false,
      });
  }, [key, section, router]);
  if (!access.resolved) return loading();
  if (settingsLoading) return loading();
  if (!page)
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">
          {t("This settings page is unavailable.")}
        </h1>
        <Link href="/settings/general" className="text-sm underline">
          {t("Back to settings")}
        </Link>
      </div>
    );
  const Component = PAGES[key];
  const kind = AGENTS[key as keyof typeof AGENTS];
  return (
    <fieldset disabled={saving || applying} aria-busy={saving || applying} className="min-w-0" data-settings-page={key}>
      {family.length > 1 && (
        <nav
          aria-label={t("Related settings")}
          className="mb-8 flex flex-wrap gap-1 border-b border-[var(--border)]/60 pb-3"
        >
          {family.map((item) => (
            <Link
              key={item.key}
              href={settingsAnchorHref(item.key)}
              scroll={false}
              aria-current={item.key === key ? "page" : undefined}
              className={`rounded-lg px-3 py-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${item.key === key ? "bg-[var(--accent)] font-medium" : "text-[var(--muted-foreground)] hover:bg-[var(--accent)]/50"}`}
            >
              {t(item.label)}
            </Link>
          ))}
        </nav>
      )}
      {Component ? (
        <Component key={key} />
      ) : kind ? (
        <Agent key={key} kind={kind} />
      ) : null}
    </fieldset>
  );
}
