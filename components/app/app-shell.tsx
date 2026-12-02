"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { CloseIcon, MenuIcon, SearchIcon } from "@/components/icons";
import { UralWordmark } from "@/components/logo";
import { IconButton } from "@/components/ui/controls";
import { clockTime, initialOf } from "@/lib/chat/display";
import { useApp } from "./app-context";
import { ChatSearch } from "./chat-search";
import { Sidebar } from "./sidebar";
import { useStored } from "./use-stored";

/*
 * The frame around every page inside the app (PLAN.md section 6): a 56px top
 * bar, a 240px sidebar that collapses to icons, and the page. On a phone the
 * sidebar is a drawer and the search opens over the top bar.
 *
 * The `data-intro` attributes mark the parts the intro animates into place,
 * and `data-ural-wordmark` is where its wordmark lands.
 */

/** From this width up the sidebar sits next to the page instead of over it. */
const WIDE = "(min-width: 768px)";

export function AppShell({ children }: { children: ReactNode }) {
  const { person, startNewChat } = useApp();
  const [sidebar, setSidebar] = useStored("ural:sidebar", "open");
  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);
  const collapsed = sidebar === "collapsed";

  // Escape closes the drawer.
  useEffect(() => {
    if (!drawer) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawer(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawer]);

  function toggleMenu() {
    if (window.matchMedia(WIDE).matches) setSidebar(collapsed ? "open" : "collapsed");
    else setDrawer((open) => !open);
  }

  return (
    <div className="flex h-dvh flex-col">
      <header data-intro="topbar" className="relative z-30 flex h-14 shrink-0 items-center gap-2 px-2 md:px-4">
        {searching ? (
          <div className="flex w-full items-center gap-2 md:hidden">
            <IconButton label="Close search" onClick={() => setSearching(false)}>
              <CloseIcon />
            </IconButton>
            <ChatSearch autoFocus onDone={() => setSearching(false)} />
          </div>
        ) : null}

        <div className={`${searching ? "hidden md:flex" : "flex"} w-full items-center gap-2`}>
          <div className="flex items-center gap-1 md:w-[224px]">
            <IconButton label="Menu" aria-expanded={drawer || undefined} onClick={toggleMenu}>
              <MenuIcon />
            </IconButton>
            <Link
              href="/"
              onClick={startNewChat}
              aria-label="ural, new chat"
              className="hit-44 flex h-10 items-center rounded-lg px-2"
            >
              <UralWordmark data-ural-wordmark aria-hidden="true" className="h-5 w-auto text-fg" />
            </Link>
          </div>

          <div className="hidden min-w-0 flex-1 justify-center md:flex">
            <div className="w-full max-w-[640px]">
              <ChatSearch />
            </div>
          </div>

          <div className="ml-auto flex items-center gap-1 md:ml-0 md:w-[224px] md:justify-end md:gap-2">
            <IconButton label="Search chats" className="md:hidden" onClick={() => setSearching(true)}>
              <SearchIcon />
            </IconButton>
            <UsagePill />
            <Link
              href="/settings"
              aria-label={`Settings. Signed in as ${person.name}`}
              title={person.name}
              className="hit-44 flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-sm font-semibold hover:bg-line-strong"
            >
              <span aria-hidden="true">{initialOf(person.name)}</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          data-intro="sidebar"
          className={`hidden shrink-0 md:block ${collapsed ? "w-[72px]" : "w-60"}`}
        >
          <Sidebar collapsed={collapsed} />
        </aside>

        <div id="ural-scroll" className="relative min-w-0 flex-1 overflow-y-auto">
          <div className="flex min-h-full flex-col">{children}</div>
        </div>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawer(false)}
            className="absolute inset-0 cursor-default bg-black/60"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-canvas shadow-2xl shadow-black"
          >
            <div className="flex h-14 shrink-0 items-center gap-1 px-2">
              <IconButton label="Close menu" autoFocus onClick={() => setDrawer(false)}>
                <CloseIcon />
              </IconButton>
              <UralWordmark aria-hidden="true" className="ml-2 h-5 w-auto text-fg" />
            </div>
            <div className="min-h-0 flex-1">
              <Sidebar onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Today's free-model requests, e.g. "31/50" (PLAN.md section 8.7). Hidden until known. */
function UsagePill() {
  const { usage } = useApp();
  if (!usage) return null;
  const resets = clockTime(usage.resetsAt);
  return (
    <span
      role="status"
      aria-label={`${usage.used} of ${usage.limit} free messages used today`}
      title={resets ? `Resets at ${resets}` : undefined}
      className="flex h-8 shrink-0 items-center rounded-full bg-raised px-3 text-sm font-medium tabular-nums"
    >
      {usage.used}/{usage.limit}
    </span>
  );
}
