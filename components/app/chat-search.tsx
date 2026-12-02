"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SearchIcon } from "@/components/icons";
import { MAX_SEARCH_CHARS, type SearchHit } from "@/lib/chat/contract";
import { sendJson } from "@/lib/client/api";

/*
 * The search field in the top bar (PLAN.md section 6): finds the person's own
 * chats by title or message text. Arrow keys move through the results, Enter
 * opens one, Escape closes the list.
 */

type Props = {
  autoFocus?: boolean;
  /** Called after a result is opened or the search is dismissed. */
  onDone?: () => void;
};

export function ChatSearch({ autoFocus, onDone }: Props) {
  const router = useRouter();
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // Ask the server a moment after typing stops; an answer that arrives after
  // the text has changed again is thrown away.
  useEffect(() => {
    const text = query.trim();
    if (!text) return;
    let current = true;
    const timer = setTimeout(() => {
      sendJson<{ hits: SearchHit[] }>("/api/search", "POST", { q: text })
        .then((data) => {
          if (!current) return;
          setHits(data.hits);
          setActive(0);
        })
        .catch(() => {
          if (current) setHits([]);
        });
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  // A click elsewhere closes the list.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function go(hit: SearchHit) {
    setOpen(false);
    setQuery("");
    setHits(null);
    router.push(`/c/${hit.chatId}`);
    onDone?.();
  }

  const showing = open && query.trim().length > 0 && hits !== null;

  return (
    <div ref={root} className="relative w-full">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
      <input
        type="search"
        role="combobox"
        aria-label="Search chats"
        aria-expanded={showing}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showing && hits[active] ? `${listId}-${active}` : undefined}
        placeholder="Search chats"
        autoComplete="off"
        autoFocus={autoFocus}
        maxLength={MAX_SEARCH_CHARS}
        value={query}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          setOpen(true);
          if (!next.trim()) setHits(null);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (open && query) setOpen(false);
            else onDone?.();
            return;
          }
          if (!showing || hits.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => (index + 1) % hits.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => (index - 1 + hits.length) % hits.length);
          } else if (event.key === "Enter") {
            event.preventDefault();
            go(hits[active]);
          }
        }}
        className="h-10 w-full rounded-full border border-line-strong bg-canvas pr-4 pl-11 text-[15px] text-fg outline-none placeholder:text-muted focus:border-fg/60 [&::-webkit-search-cancel-button]:hidden"
      />

      {showing && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Chats found"
          className="absolute top-full right-0 left-0 z-50 mt-2 max-h-[60vh] overflow-y-auto rounded-xl border border-line-strong bg-surface p-1 shadow-2xl shadow-black/60"
        >
          {hits.length === 0 && <li className="px-3 py-3 text-sm text-muted">No chats found.</li>}
          {hits.map((hit, index) => (
            <li
              key={hit.chatId}
              id={`${listId}-${index}`}
              role="option"
              data-leaves-chat
              aria-selected={index === active}
              onPointerEnter={() => setActive(index)}
              onClick={() => go(hit)}
              className={`cursor-pointer rounded-lg px-3 py-2 ${index === active ? "bg-raised" : ""}`}
            >
              <p className="truncate text-sm font-medium">{hit.title}</p>
              {hit.snippet && <p className="truncate text-sm text-muted">{hit.snippet}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
