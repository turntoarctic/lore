import { Suspense } from "react";

import { ReadingLibraryPage } from "@/widgets/reading/library/ReadingLibrary";

export default function ReadingPage() {
  return (
    <Suspense fallback={null}>
      <ReadingLibraryPage />
    </Suspense>
  );
}
