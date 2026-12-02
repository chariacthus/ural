"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { UralWordmark } from "@/components/logo";
import { useApp } from "./app-context";

/*
 * The frame around every page inside the app. For now it is only the top
 * bar; the sidebar, search and counter arrive with the chat (milestone 2).
 */

export function AppShell({ children }: { children: ReactNode }) {
  const { person } = useApp();
  const initial = person.name.trim().charAt(0).toUpperCase() || "?";

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line px-4">
        <Link href="/" aria-label="ural, home" className="flex h-11 items-center rounded-lg px-1">
          <UralWordmark data-ural-wordmark className="h-5 w-auto text-fg" />
        </Link>

        <nav className="ml-auto flex items-center gap-2" aria-label="Account">
          {person.isAdmin && (
            <Link
              href="/admin"
              className="flex h-11 items-center rounded-full px-4 text-sm text-fg hover:bg-raised sm:h-9"
            >
              Admin
            </Link>
          )}
          <span
            className="flex size-8 items-center justify-center rounded-full bg-raised text-sm font-semibold"
            title={person.name}
            aria-label={`Signed in as ${person.name}`}
            role="img"
          >
            {initial}
          </span>
        </nav>
      </header>

      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
