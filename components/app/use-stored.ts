"use client";

import { useCallback, useSyncExternalStore } from "react";

/*
 * A small preference kept in this browser's localStorage: whether the sidebar
 * is collapsed, which model is chosen. Never anything a person wrote or
 * attached. Until the page is live in the browser the fallback is used, so
 * the server-rendered page and the first client render agree.
 */

const CHANGED = "ural:stored";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // Storage can be blocked; the preference then simply does not stick.
  }
}

export function useStored(key: string, fallback: string): [string, (value: string) => void] {
  const subscribe = useCallback(
    (notify: () => void) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) notify();
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener(CHANGED, notify);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(CHANGED, notify);
      };
    },
    [key],
  );

  const value = useSyncExternalStore(
    subscribe,
    () => read(key) ?? fallback,
    () => fallback,
  );

  const set = useCallback(
    (next: string) => {
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // See read().
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key],
  );

  return [value, set];
}

/** True once the page is live in the browser; false in the server-rendered page. */
export function useIsLive(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
