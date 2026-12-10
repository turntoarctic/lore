/**
 * 目录条目 id → [Simple Icons](https://simpleicons.org) slug。
 *
 * 品牌图标流水线中手工维护的一半。`brand-icons.generated.ts` 由本文件加上
 * `simple-icons` 包，通过 `scripts/build-brand-icons.mts` 生成，该脚本在
 * slug 不存在时会**失败**——所以这里的拼写错误是构建错误，而不是悄悄
 * 缺失的图标。
 *
 * 为什么打包而不是运行时获取：为每个已安装服务在渲染时获取图标，等于告诉
 * 那家供应商（或 favicon 代理）谁在访问、还安装了什么。Simple Icons 是
 * CC0 许可，因此图标路径随应用一起发布，浏览器完全不发请求。上游的
 * CLI-Anything hub 与 nanobot 都会外链一串 favicon；这里是同样的图标，
 * 但没有那次外呼。
 *
 * 覆盖是有意保持部分的。较新的 MCP 品牌（Exa、Tavily、Firecrawl、Apify、
 * Jina、Context7、Linkup、Browserbase、Hyperbrowser、FastMCP、DeepWiki）
 * 完全不在 Simple Icons 中，而一个错误但存在的标志比首字母组合更糟。
 * 这里缺失的一切都回退到字母组合图案，它是体面的二等公民。
 *
 * 新增一个：在 simpleicons.org 找到 slug，添加一行，重新运行
 * `npm run build:brand-icons`。商标归其所有者；这些标识仅用于指代产品，
 * 不构成任何背书（见商店中的声明）。
 */

/** MCP 目录 id（`deeptutor/services/mcp/catalog/vendor/curated.json`）。 */
export const MCP_BRAND_SLUGS: Readonly<Record<string, string>> = {
  airtable: "airtable",
  "baidu-maps": "baidu",
  "brave-search": "brave",
  "chakra-ui": "chakraui",
  clerk: "clerk",
  "cloudflare-docs": "cloudflare",
  convex: "convex",
  github: "github",
  // 该服务器只是 git 托管的薄封装；git 标志才是诚实的。
  gitmcp: "git",
  "google-maps": "googlemaps",
  huggingface: "huggingface",
  neon: "neon",
  postman: "postman",
  pubmed: "pubmed",
  stripe: "stripe",
  supabase: "supabase",
  svelte: "svelte",
  wolfram: "wolfram",
  zapier: "zapier",
};

/** CLI 应用 id（`deeptutor/services/cli_apps/vendor/catalog.json`）。 */
export const CLI_BRAND_SLUGS: Readonly<Record<string, string>> = {
  "1password-cli": "1password",
  adguardhome: "adguard",
  "android-cli": "android",
  "arcgis-pro": "arcgis",
  audacity: "audacity",
  blender: "blender",
  // 两个浏览器 harness 都通过 DevTools 协议驱动 Chrome。
  browser: "googlechrome",
  "browser-cdp": "googlechrome",
  // 一个没有自有品牌的 Rust CLI。
  clibrowser: "rust",
  contentful: "contentful",
  "dify-workflow": "dify",
  drawio: "diagramsdotnet",
  elevenlabs: "elevenlabs",
  "eth2-quickstart": "ethereum",
  firefly: "fireflyiii",
  "firefly-iii": "fireflyiii",
  freecad: "freecad",
  "generate-veo-video": "googlegemini",
  gimp: "gimp",
  godot: "godotengine",
  "hacker-feeds-cli": "ycombinator",
  inkscape: "inkscape",
  iterm2: "iterm2",
  jimeng: "bytedance",
  joplin: "joplin",
  kdenlive: "kdenlive",
  krita: "krita",
  libreoffice: "libreoffice",
  // 该调试器随 LLVM 一起发布，没有自己的标志。
  lldb: "llvm",
  mailchimp: "mailchimp",
  mermaid: "mermaid",
  minimax: "minimax",
  "minimax-cli": "minimax",
  n8n: "n8n",
  notebooklm: "googlegemini",
  "nsight-graphics": "nvidia",
  "obs-studio": "obsstudio",
  obsidian: "obsidian",
  "obsidian-agent-cli": "obsidian",
  "obsidian-cli": "obsidian",
  ollama: "ollama",
  pm2: "pm2",
  // 一个用于临床报告的 R 包。
  py4csr: "r",
  qgis: "qgis",
  safari: "safari",
  sanity: "sanity",
  sentry: "sentry",
  shopify: "shopify",
  siyuan: "siyuan",
  sketch: "sketch",
  slay_the_spire_ii: "steam",
  suno: "suno",
  ueatelier: "unrealengine",
  unrealinsights: "unrealengine",
  // WeCom 即企业微信；Simple Icons 只有微信的标志。
  wecom: "wechat",
  zoom: "zoom",
  zotero: "zotero",
};

/** 生成文件必须包含的所有 slug，已去重。 */
export function referencedSlugs(): string[] {
  return [
    ...new Set([
      ...Object.values(MCP_BRAND_SLUGS),
      ...Object.values(CLI_BRAND_SLUGS),
    ]),
  ].sort();
}
