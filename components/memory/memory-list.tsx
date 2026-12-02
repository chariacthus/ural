"use client";

import { useEffect, useState } from "react";
import { TrashIcon } from "@/components/icons";
import { getJson, sendJson } from "@/lib/client/api";
import type { MemoryItem } from "@/lib/memory/store";

/** What ural remembers about the person: each fact can be deleted (PLAN.md section 8.6). */
export function MemoryList({ initial }: { initial: MemoryItem[] }) {
  const [items, setItems] = useState(initial);
  const [failed, setFailed] = useState(false);

  // The page stays alive in the background; look again each time it is shown.
  useEffect(() => {
    let current = true;
    getJson<{ memories: MemoryItem[] }>("/api/memories")
      .then((data) => {
        if (current) setItems(data.memories);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  async function forget(id: string) {
    setFailed(false);
    try {
      await sendJson("/api/memories", "DELETE", { id });
      setItems((list) => list.filter((item) => item.id !== id));
    } catch {
      setFailed(true);
    }
  }

  if (items.length === 0) {
    return (
      <p className="mt-3 text-muted">
        Nothing yet. When you tell ural something lasting about yourself, it shows up here.
      </p>
    );
  }

  return (
    <>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-danger">
          That didn&apos;t work. Try again.
        </p>
      )}
      <ul className="mt-4 flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 rounded-xl bg-surface py-2 pr-2 pl-4">
            <p className="min-w-0 flex-1 break-words">{item.text}</p>
            <button
              type="button"
              onClick={() => void forget(item.id)}
              aria-label={`Forget: ${item.text}`}
              title="Forget this"
              className="hit-44 flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-fg"
            >
              <TrashIcon className="size-5" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
