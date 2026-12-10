// 网页搜索供应商实际使用哪些连接字段。
//
// 答案来自后端的规格表（`deeptutor/services/config/provider_runtime.py`
// 中的 `SEARCH_PROVIDERS`），由 `deeptutor/api/routers/settings.py` 中的
// `_provider_choices` 按供应商提供。这里刻意不放供应商表 —— 第二份副本
// 正是此前 web 端把后端仍支持的 Serper 标记为弃用的原因。
//
// 在选项加载完成之前（以及没有条目的自定义或已退役供应商名称），所有
// 字段都会显示：宁可多出一个控件，也不隐藏供应商真正需要的字段。

import type { ProviderOption } from "@/modules/settings/store/SettingsStore";

export type SearchProviderFieldSpec = {
  /** 供应商使用 API key 认证。 */
  apiKey: boolean;
  /** 供应商通过 Base URL 配置。 */
  baseUrl: boolean;
  /** Base URL 为必填 —— 没有它供应商无法工作。 */
  baseUrlRequired: boolean;
};

const ALL_FIELDS: SearchProviderFieldSpec = {
  apiKey: true,
  baseUrl: true,
  baseUrlRequired: false,
};

/**
 * 根据描述搜索供应商的后端选项，确定显示哪些连接字段。未知、自定义、
 * 已退役或尚未加载的供应商回退为显示所有字段。
 */
export function searchProviderFields(
  provider: string | null | undefined,
  option?: ProviderOption | null,
): SearchProviderFieldSpec {
  const key = (provider ?? "").trim().toLowerCase();
  if (!key) return ALL_FIELDS;
  if (!option || option.status === "deprecated") return ALL_FIELDS;
  if (option.requires_api_key === undefined) return ALL_FIELDS;
  const baseUrl = Boolean(option.requires_base_url);
  return {
    apiKey: Boolean(option.requires_api_key),
    baseUrl,
    baseUrlRequired: baseUrl,
  };
}
