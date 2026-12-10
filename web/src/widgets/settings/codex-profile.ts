import type {
  CatalogProfile,
  ProviderOption,
  ServiceName,
} from "@/modules/settings/store/SettingsStore";

/** 后端在其 Codex OAuth 服务所拥有的配置档案上打的标记。 */
export const CODEX_MANAGED_BY = "openai_codex_oauth";

/** 由 Codex OAuth 服务写入的配置档案在设置表单中是只读的。 */
export function isManagedCodexProfile(
  profile: Pick<CatalogProfile, "managed_by"> | null | undefined,
): boolean {
  return profile?.managed_by === CODEX_MANAGED_BY;
}

/** 托管的配置档案只有在完成账号绑定刷新后才可能接受推理档位覆盖。 */
export function isBoundManagedCodexProfile(
  profile:
    | Pick<CatalogProfile, "managed_by" | "codex_account_binding">
    | null
    | undefined,
): boolean {
  return (
    isManagedCodexProfile(profile) &&
    typeof profile?.codex_account_binding === "string" &&
    Boolean(profile.codex_account_binding.trim())
  );
}

/**
 * 配置档案是否通过 Codex OAuth 而非手动输入的凭据进行认证。
 *
 * 即使供应商列表尚未加载，托管档案也会被判定为符合条件，这样重新加载
 * 时绝不会在仅支持 OAuth 的档案上短暂渲染出 API-key 字段。
 */
export function isCodexOAuthProfile(
  service: ServiceName,
  providerValue: string,
  providerOption: Pick<ProviderOption, "auth_mode"> | undefined,
  profile: Pick<CatalogProfile, "managed_by"> | null | undefined,
): boolean {
  return (
    service === "llm" &&
    providerValue === "openai_codex" &&
    (providerOption?.auth_mode === "oauth" || isManagedCodexProfile(profile))
  );
}
