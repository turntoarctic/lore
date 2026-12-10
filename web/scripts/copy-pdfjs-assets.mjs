import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const sourceRoot = path.join(webRoot, "node_modules", "pdfjs-dist");
const targetRoot = path.join(webRoot, "public", "pdfjs");

// `wasm` 为 wasmUrl 提供解码器（JPEG2000/JBIG2/QCMS），`cmaps` 为 cMapUrl
// 提供（CID 字体使用的预定义字符映射）。
const ASSET_DIRS = ["wasm", "cmaps"];

/**
 * 把 PDF.js 的解码器与字符映射资源复制进 public 资产目录。
 *
 * PDF.js 把 OpenJPEG/JBIG2/QCMS WebAssembly 模块与预定义 CMap 文件放在其
 * JS bundle 之外，并在运行时从 `wasmUrl` 与 `cMapUrl` 解析。打包器的独立
 * 追踪不会自动包含这些包内文件，否则发布构建会把使用 JPEG2000 的 PDF
 * 渲染成空白页，并且文本使用 CID 字体的 PDF（绝大多数中日韩文档）会
 * 整段缺失文字。
 */
export function copyPdfjsAssets() {
  for (const assetDir of ASSET_DIRS) {
    const sourceDir = path.join(sourceRoot, assetDir);
    if (!existsSync(sourceDir)) {
      throw new Error(
        `Missing PDF.js assets at ${sourceDir}. Run npm install first.`,
      );
    }

    const targetDir = path.join(targetRoot, assetDir);
    rmSync(targetDir, { recursive: true, force: true });
    mkdirSync(targetDir, { recursive: true });
    cpSync(sourceDir, targetDir, { recursive: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  copyPdfjsAssets();
}
