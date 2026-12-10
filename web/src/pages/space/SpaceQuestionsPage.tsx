import { Suspense } from "react";
import { PracticePage } from "@/widgets/learning/practice/PracticePage";
import { LearningSkeleton } from "@/widgets/learning/LearningShell";

export default function SpaceQuestionsPage() {
  return (
    <Suspense fallback={<LearningSkeleton />}>
      <PracticePage mode="library" />
    </Suspense>
  );
}
