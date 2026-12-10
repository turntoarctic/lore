import { knowledgeBaseRef } from "@/utils/knowledge-helpers";
import { useEffect, useMemo, useState } from "react";
import {
  knowledgeBaseFilePath,
  knowledgeBaseFilePreviewTextPath,
  type KnowledgeBaseFile,
} from "@/modules/knowledge/api/files";
import type { KnowledgeBase } from "@/utils/knowledge-helpers";
import type { TaskState } from "@/hooks/useKnowledgeProgress";
import type { FilePreviewSource } from "@/widgets/chat/preview/previewerFor";
import { useCollapsiblePanel } from "@/hooks/useCollapsiblePanel";
import KbDocumentList from "./KbDocumentList";
import KbFilePreview from "./KbFilePreview";
import KbVisualCoverage from "./KbVisualCoverage";

interface KbFilesTabProps {
  kb: KnowledgeBase;
  task?: TaskState;
}

/**
 * "文件"标签页的主从视图：左侧是原始文档列表，右侧是内联预览面板。
 * 父级知识库列表（位于 `/knowledge-bases`）和这里的文件列表都可以折叠为
 * 仅图标的窄条，以便为实际的预览内容腾出水平空间。
 */
export default function KbFilesTab({ kb, task }: KbFilesTabProps) {
  const kbRef = knowledgeBaseRef(kb);
  const [selectedFile, setSelectedFile] = useState<KnowledgeBaseFile | null>(
    null,
  );
  const fileListPanel = useCollapsiblePanel("knowledge-file-list");

  // 当活跃的创建/上传任务结束时递增 refreshKey，让新索引的文件自动出现。
  const taskExecuting = task?.executing === true;
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (!taskExecuting) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRefreshKey((n) => n + 1);
    }
  }, [taskExecuting]);

  const previewSource = useMemo<FilePreviewSource | null>(() => {
    if (!selectedFile) return null;
    return {
      filename: selectedFile.name,
      mimeType: selectedFile.mime_type ?? undefined,
      url: knowledgeBaseFilePath(kbRef, selectedFile.name),
      extractedTextUrl: knowledgeBaseFilePreviewTextPath(
        kbRef,
        selectedFile.name,
      ),
      size: selectedFile.size,
      id: `${kbRef}/${selectedFile.name}`,
    };
  }, [kbRef, selectedFile]);

  return (
    <div
      className={`flex h-full min-h-0 md:flex-row ${
        fileListPanel.collapsed ? "flex-row" : "flex-col"
      }`}
    >
      <KbDocumentList
        kbName={kbRef}
        refreshKey={refreshKey}
        selectedFile={selectedFile?.name ?? null}
        onSelect={setSelectedFile}
        collapsed={fileListPanel.collapsed}
        onToggleCollapsed={fileListPanel.toggle}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {selectedFile && <KbVisualCoverage key={`${kbRef}/${selectedFile.name}`} kbName={kbRef} sourcePath={selectedFile.name} revision={refreshKey} />}
        <KbFilePreview
          source={previewSource}
          fileListCollapsed={fileListPanel.collapsed}
          onToggleFileList={fileListPanel.toggle}
        />
      </div>
    </div>
  );
}
