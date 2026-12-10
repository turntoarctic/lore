import { ReadingFolderPage as ReadingFolderPageView } from "@/widgets/reading/library/ReadingFolder";
import { useParams } from "@/router/navigation";

/** 阅读文件夹页：动态段经路由桥接层获取。 */
export default function ReadingFolderPage() {
  const { folderId } = useParams<{ folderId: string }>();
  return <ReadingFolderPageView folderId={decodeURIComponent(folderId)} />;
}
