import { useEffect } from "react";

import type { SessionViewerPanelHandle } from "@/widgets/chat/home/SessionViewerPanel";
import { useGeogebraTabOpener } from "@/providers/GeogebraTabContext";
import { useQuizFollowupController } from "@/providers/QuizFollowupContext";

/** 将消息内的测验/GeoGebra 动作连接到界面共享的查看器。 */
export function ChatViewerBridges({
  viewerPanelRef,
}: {
  viewerPanelRef: React.MutableRefObject<SessionViewerPanelHandle | null>;
}) {
  const quiz = useQuizFollowupController();
  const geogebra = useGeogebraTabOpener();

  useEffect(() => {
    quiz.setOpenTabHandler((context) => {
      viewerPanelRef.current?.openQuizFollowupTab(context);
    });
    return () => quiz.setOpenTabHandler(null);
  }, [quiz, viewerPanelRef]);

  useEffect(() => {
    if (!geogebra) return;
    geogebra.setOpenHandler((payload) => {
      viewerPanelRef.current?.openGeogebraTab(payload);
    });
    return () => geogebra.setOpenHandler(null);
  }, [geogebra, viewerPanelRef]);

  return null;
}
