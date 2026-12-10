import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "@/router/navigation";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { CreateTopicWizard } from "@/widgets/space/learning/CreateTopicWizard";
import { TopicAtlas } from "@/widgets/space/learning/TopicAtlas";
import { learningLibrary } from "@/utils/learning-library";
import { useCreateRequest, requestedLearningCreation } from "@/widgets/learning/create-request";
import { type MasteryTopic } from "@/utils/learning-api";
import {
  masteryOpeningScope,
  masteryOpeningMessage,
  masterySessionRoute,
} from "@/utils/mastery-mode";
import { setPendingPrompt } from "@/utils/pending-prompt";
import { setPendingLLMSelection } from "@/utils/pending-llm-selection";

function MasteryPathRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const [topics, setTopics] = useState<MasteryTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(requestedLearningCreation);
  const wizardTriggerRef = useRef<HTMLElement | null>(null);
  useCreateRequest(() => setWizardOpen(true));

  const loadTopics = useCallback(async () => {
    setError(null);
    try {
      const result = await learningLibrary<MasteryTopic>("mastery");
      setTopics(result.items);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("The atlas could not be loaded."),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadTopics();
  }, [loadTopics]);


  return (
    <>
      <TopicAtlas
        topics={topics}
        loading={loading}
        error={error}
        onCreate={(trigger) => {
          wizardTriggerRef.current = trigger;
          setWizardOpen(true);
        }}
        onRetry={() => {
          setLoading(true);
          void loadTopics();
        }}
      />
      {wizardOpen && (
        <CreateTopicWizard
          returnFocusRef={wizardTriggerRef}
          onClose={() => setWizardOpen(false)}
          onCreated={async (topic, selection) => {
            setWizardOpen(false);
            // 直接进入该目标的提纲会话：目标创建时没有提纲，而这类会话
            // 正是设计提纲的会话 —— 它不能考核学习者，并且打开时会
            // 主动阅读学习者的资料，而不是等待提示。
            // 用户按下的按钮就是请求；会话通过直接发送它来开场，
            // 而不是让用户再复述一遍。
            setPendingPrompt(
              masteryOpeningMessage("outline", t),
              masteryOpeningScope(topic.path_id, "outline"),
            );
            setPendingLLMSelection(
              `mastery.outline.${topic.path_id}`,
              selection,
            );
            router.push(masterySessionRoute(topic.path_id, "outline"));
          }}
        />
      )}
    </>
  );
}

export default function MasteryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--muted-foreground)]" />
        </div>
      }
    >
      <MasteryPathRoute />
    </Suspense>
  );
}
