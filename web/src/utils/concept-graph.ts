import type { ConceptGraph } from "@/utils/book-types";

function safeNodeId(nodeId: string, used: Set<string>): string {
  const cleaned =
    (nodeId || "n").replace(/[^\p{L}\p{N}]/gu, "_").replace(/^_+|_+$/g, "") ||
    "n";
  let candidate = cleaned.slice(0, 32);
  let suffix = 1;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${cleaned.slice(0, 30)}_${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

function safeLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").replaceAll('"', "'") || "concept";
}

/**
 * 从结构化图数据重建确定性的 Mermaid 源码。
 *
 * 旧版本创建的已存储书籍可能携带已被截断的 Mermaid 标签，尽管其结构化
 * 节点保留了完整标题。从结构化来源渲染可以就地修复这些书籍。
 */
export function renderConceptGraphMermaid(graph: ConceptGraph): string {
  if (graph.nodes.length === 0) {
    return 'graph TD\n  empty["(no concepts yet)"]';
  }

  const chapterMode = graph.nodes.some((node) => Boolean(node.chapter_id));
  const used = new Set<string>();
  const idMap = new Map<string, string>();
  const lines = ["graph TD"];
  let chapterSequence = 0;

  for (const node of graph.nodes) {
    const id = safeNodeId(node.id || node.label, used);
    idMap.set(node.id, id);
    const label = safeLabel(node.label);
    if (chapterMode && node.chapter_id) {
      chapterSequence += 1;
      lines.push(
        `  ${id}["${String(chapterSequence).padStart(2, "0")} · ${label}"]`,
      );
    } else if (chapterMode) {
      lines.push(`  ${id}(["${label}"])`);
    } else {
      lines.push(`  ${id}["${label}"]`);
    }
  }

  const arrows = new Map([
    ["depends_on", "-->"],
    ["extends", "==>"],
    ["related", "-.->"],
  ]);
  for (const edge of graph.edges) {
    const source = idMap.get(edge.src);
    const target = idMap.get(edge.dst);
    if (source && target) {
      lines.push(`  ${source} ${arrows.get(edge.relation) || "-->"} ${target}`);
    }
  }
  return lines.join("\n");
}
