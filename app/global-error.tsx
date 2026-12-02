"use client";

import { QuietButton, QuietScreen } from "@/components/entry/quiet-screen";
import "./globals.css";

/** The last resort, when even the root layout fails. It must bring its own html and body. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col bg-black">
        <title>ural</title>
        <QuietScreen>
          <QuietButton onClick={retry} />
        </QuietScreen>
      </body>
    </html>
  );
}
