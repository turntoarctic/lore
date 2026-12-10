import { Suspense } from "react";
import { PracticePage } from "@/widgets/learning/practice/PracticePage";
import { LearningSkeleton } from "@/widgets/learning/LearningShell";

export default function LearningPracticePage() {
  return <Suspense fallback={<LearningSkeleton />}><PracticePage /></Suspense>;
}
