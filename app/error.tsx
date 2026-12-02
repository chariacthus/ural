"use client";

import { QuietButton, QuietScreen } from "@/components/entry/quiet-screen";

/**
 * Something failed while rendering, for example the database could not be
 * reached. Wordless, because this can appear where the entry screen would be:
 * the mark, and an arrow to try again.
 */
export default function ErrorScreen({ retry }: { error: unknown; retry: () => void }) {
  return (
    <QuietScreen>
      <QuietButton onClick={retry} />
    </QuietScreen>
  );
}
