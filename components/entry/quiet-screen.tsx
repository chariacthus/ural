import type { ReactNode } from "react";
import { UralMark } from "@/components/logo";

/*
 * The screen for everything that can go wrong before someone is inside:
 * an address that does not exist, or the site failing. Like the entry screen
 * it shows no words (PLAN.md hard rule 2): only the mark, and optionally one
 * control beneath it.
 */
export function QuietScreen({ children }: { children?: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-1 flex-col items-center justify-center gap-10 bg-black px-6">
      {/* A plain link on purpose: after a failure, a full page load is the clean way back. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" aria-label="ural" className="rounded-lg p-2">
        <UralMark aria-hidden="true" className="h-10 w-auto text-fg" />
      </a>
      {children}
    </main>
  );
}

/** The same round arrow as on the entry screen: "go". */
export function QuietButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="enter"
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-full bg-raised text-fg"
    >
      <svg
        viewBox="0 0 20 20"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 10h12M11 5l5 5-5 5" />
      </svg>
    </button>
  );
}
