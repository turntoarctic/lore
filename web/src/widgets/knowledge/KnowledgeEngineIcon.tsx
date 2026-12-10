import Image from "@/widgets/common/Image";
import { Database } from "lucide-react";

/**
 * 知识引擎与实时知识源的品牌图标。
 *
 * 资源以 vendored 方式放在 /public 下，确保知识中心在离线/自托管部署中
 * 依然可用。LightRAG 有意对其嵌入版和服务器版都使用 HKUDS 组织头像。
 */
const KNOWLEDGE_ICONS: Record<string, string> = {
  llamaindex: "/knowledge-engine-icons/llamaindex.png",
  pageindex: "/knowledge-engine-icons/pageindex.png",
  "pageindex-oss": "/knowledge-engine-icons/pageindex.png",
  graphrag: "/knowledge-engine-icons/graphrag.png",
  lightrag: "/knowledge-engine-icons/lightrag.jpg",
  "lightrag-server": "/knowledge-engine-icons/lightrag.jpg",
  ima: "/knowledge-engine-icons/tencent-ima.svg",
  obsidian: "/knowledge-engine-icons/obsidian.svg",
  marginnote4: "/knowledge-engine-icons/marginnote.png",
};

export function knowledgeSourceIconId(input: {
  provider?: string | null;
  type?: string | null;
}): string {
  if (input.type === "obsidian") return "obsidian";
  if (input.type === "marginnote4") return "marginnote4";
  return input.provider || "llamaindex";
}

export default function KnowledgeEngineIcon({
  engine,
  size = 20,
  className = "",
}: {
  engine?: string | null;
  size?: number;
  className?: string;
}) {
  const source = engine ? KNOWLEDGE_ICONS[engine] : undefined;
  if (!source) {
    return (
      <Database
        size={size}
        strokeWidth={1.7}
        className={`shrink-0 ${className}`.trim()}
      />
    );
  }

  return (
    <Image
      src={source}
      alt=""
      aria-hidden
      width={size}
      height={size}
      sizes={`${size}px`}
      quality={75}
      // 优化器拒绝不带 `dangerouslyAllowSVG` 的 SVG；这两个图标本身就是
      // 很小的矢量图，因此直接原样提供。
      unoptimized={source.endsWith(".svg")}
      draggable={false}
      className={`shrink-0 select-none object-contain ${className}`.trim()}
    />
  );
}
