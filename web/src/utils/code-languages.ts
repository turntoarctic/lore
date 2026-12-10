/**
 * 代码文件语法高亮的唯一事实来源。
 *
 * 每个条目把一个附件扩展名（或特殊文件名）映射到 ``react-syntax-highlighter``
 * 期望的 Prism 语言名。凡列在此处的扩展名：
 *
 *   - 会被 ``previewerFor`` 识别为 "code" 预览类型（因此抽屉会路由到
 *     ``TextPreview``，并在 ``RichCodeBlock`` 内渲染）；
 *   - 会在抽屉头部显示相应的语言标签；
 *   - 假定后端已通过 ``FileTypeRouter.TEXT_EXTENSIONS``
 *    （deeptutor/services/rag/file_routing.py）和前端的 ``TEXT_LIKE_EXTS``
 *    （web/lib/doc-attachments.ts）学会接受该扩展名。
 *
 * 新增一种语言只需在这里改一行。新增一个全新的文件扩展名还需要上面两个
 * 上传侧的列表，否则后端会拒绝上传。
 */

/** 扩展名（小写、带前导点）→ Prism 语言名。 */
export const CODE_EXT_TO_LANG: Record<string, string> = {
  // 主流语言
  ".py": "python",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".jsx": "jsx",
  ".tsx": "tsx",
  ".java": "java",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".scala": "scala",
  ".groovy": "groovy",
  ".gradle": "groovy",

  // 系统语言
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".cxx": "cpp",
  ".hpp": "cpp",
  ".hh": "cpp",
  ".hxx": "cpp",
  ".cs": "csharp",
  ".go": "go",
  ".rs": "rust",
  ".zig": "zig",
  ".nim": "nim",

  // Apple 平台
  ".swift": "swift",
  ".m": "objectivec",
  ".mm": "objectivec",

  // 脚本语言
  ".rb": "ruby",
  ".php": "php",
  ".pl": "perl",
  ".pm": "perl",
  ".lua": "lua",
  ".r": "r",
  ".jl": "julia",
  ".dart": "dart",

  // 函数式语言
  ".hs": "haskell",
  ".clj": "clojure",
  ".cljs": "clojure",
  ".cljc": "clojure",
  ".ex": "elixir",
  ".exs": "elixir",
  ".erl": "erlang",
  ".ml": "ocaml",
  ".mli": "ocaml",
  ".fs": "fsharp",
  ".fsx": "fsharp",
  ".lisp": "lisp",
  ".lsp": "lisp",
  ".scm": "scheme",
  ".rkt": "racket",

  // Web 框架
  ".vue": "markup", // 单文件组件；Prism 的 vue 插件未必打包在内——用 markup 作为安全回退
  ".svelte": "markup",

  // Web 标记 / 样式
  ".html": "markup",
  ".htm": "markup",
  ".xml": "markup",
  ".css": "css",
  ".scss": "scss",
  ".sass": "sass",
  ".less": "less",
  ".sol": "solidity",

  // Shell
  ".sh": "bash",
  ".bash": "bash",
  ".zsh": "bash",
  ".fish": "bash",
  ".ps1": "powershell",
  ".vim": "vim",

  // 数据 / 配置
  ".json": "json",
  ".jsonc": "json",
  ".json5": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".ini": "ini",
  ".cfg": "ini",
  ".properties": "ini",

  // 构建 / 基础设施
  ".sql": "sql",
  ".graphql": "graphql",
  ".gql": "graphql",
  ".proto": "protobuf",
  ".cmake": "cmake",
  ".mk": "makefile",
  ".dockerfile": "docker",
  ".tf": "hcl",
  ".hcl": "hcl",
  ".nginxconf": "nginx",

  // 排版
  ".tex": "latex",
  ".latex": "latex",
  ".bib": "latex",
};

/**
 * 特殊文件名（无扩展名或仅有 shebang）。按小写比较。
 * 在 ``langForFilename`` 中先于扩展名查找被映射。
 */
const NAMED_FILES: Record<string, string> = {
  dockerfile: "docker",
  makefile: "makefile",
  cmakelists: "cmake",
  "cmakelists.txt": "cmake",
  rakefile: "ruby",
  gemfile: "ruby",
  vagrantfile: "ruby",
  "nginx.conf": "nginx",
  ".bashrc": "bash",
  ".zshrc": "bash",
  ".bash_profile": "bash",
  ".profile": "bash",
};

/** ``CODE_EXT_TO_LANG`` 覆盖的全部扩展名集合。 */
export const CODE_EXTS: ReadonlySet<string> = new Set(
  Object.keys(CODE_EXT_TO_LANG),
);

/**
 * 为*文件名*解析 Prism 语言。
 *
 * 先看裸文件名（如 ``Dockerfile``），再回退到扩展名。文件不是已识别的
 * 代码语言时返回 ``null``——调用方应将其渲染为普通等宽文本。
 */
export function langForFilename(filename: string): string | null {
  if (!filename) return null;
  const lastSlash = filename.lastIndexOf("/");
  const base = (
    lastSlash >= 0 ? filename.slice(lastSlash + 1) : filename
  ).toLowerCase();
  if (NAMED_FILES[base]) return NAMED_FILES[base];

  const dotIdx = base.lastIndexOf(".");
  if (dotIdx < 0) return null;
  const ext = base.slice(dotIdx);
  return CODE_EXT_TO_LANG[ext] ?? null;
}
