import lazyComponent from "@/router/lazy-component";
import { useParams } from "@/router/navigation";

import NoteWorkspace from "@/modules/notes/components/NoteWorkspace";

const Companion = lazyComponent(() => import("@/modules/notes/components/NoteCompanion"), { ssr: false });

export default function CoWriterDocPage() {
  const params = useParams<{ docId?: string | string[] }>();
  const rawDocId = params?.docId;
  const docId = Array.isArray(rawDocId)
    ? (rawDocId[0] ?? "")
    : (rawDocId ?? "");

  return <NoteWorkspace key={docId} docId={docId} companion={Companion} />;
}
