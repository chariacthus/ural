"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  findAppParts,
  findAppWordmark,
  releaseAudio,
  runIntro,
  unlockAudio,
} from "@/components/intro";
import { UralMark } from "@/components/logo";

/*
 * The entry screen (PLAN.md section 7.1). Hard rule: no words on this screen
 * except the logo and the one-word placeholder "key". A wrong key and a
 * lockout are shown without text: a shake with a red edge, and a thin line
 * that drains while entry is locked.
 */

/** Length of a full lockout, used to scale the draining line. */
const FULL_LOCK_SECONDS = 15 * 60;

type Props = {
  /** Seconds of lockout left when the page was rendered; 0 if not locked. */
  lockedForSeconds: number;
};

/**
 * The rectangle the dots of the typed key take up on screen, for the intro
 * to break them into light. The browser draws one bullet per character.
 */
function dotsRect(input: HTMLInputElement): DOMRect {
  const box = input.getBoundingClientRect();
  let width = box.width;
  const context = document.createElement("canvas").getContext("2d");
  if (context) {
    context.font = getComputedStyle(input).font;
    const typed = context.measureText("\u2022".repeat(input.value.length)).width;
    if (typed > 0) width = Math.min(width, typed);
  }
  return new DOMRect(box.left, box.top, width, box.height);
}

/** False in the server-rendered page, true once this component is live in the browser. */
function useIsLive(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function EntryScreen({ lockedForSeconds }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  // Made in the click that sends the key, so the intro's sound is allowed to play.
  const audioRef = useRef<AudioContext | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [shake, setShake] = useState(false);
  const [lock, setLock] = useState(Math.max(0, lockedForSeconds));

  // Until the page's script is running, the form would be sent by the browser
  // itself, which puts the key in the address. So the field stays switched
  // off until then (and the form is a POST, so even that could not happen).
  const live = useIsLive();
  const locked = lock > 0;
  const usable = live && !locked;

  // Unlock when the lock runs out.
  useEffect(() => {
    if (lock <= 0) return;
    const timer = setTimeout(() => setLock(0), lock * 1000);
    return () => clearTimeout(timer);
  }, [lock]);

  // The red edge fades after 600 ms, the shake lasts 300 ms.
  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setWrong(false), 600);
    return () => clearTimeout(timer);
  }, [wrong]);

  useEffect(() => {
    if (!shake) return;
    const timer = setTimeout(() => setShake(false), 300);
    return () => clearTimeout(timer);
  }, [shake]);

  // Give the field to the person as soon as it can be used.
  useEffect(() => {
    if (usable && !busy) inputRef.current?.focus();
  }, [usable, busy]);

  /** A wrong key: red edge, shake, and the field is emptied. */
  function refuse() {
    setBusy(false);
    setWrong(true);
    setShake(true);
    if (inputRef.current) inputRef.current.value = "";
  }

  /** The server could not be reached: shake, but keep what was typed. */
  function stumble() {
    setBusy(false);
    setShake(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !usable) return;

    const key = inputRef.current?.value ?? "";
    if (!key.trim()) return refuse();

    setBusy(true);
    // Whether this person gets the intro is only known once the server has
    // answered, and by then it is too late to ask the browser for sound.
    audioRef.current ??= unlockAudio();
    let response: Response;
    try {
      response = await fetch("/api/enter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      });
    } catch {
      return stumble();
    }

    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
      setLock(Number.isFinite(seconds) && seconds > 0 ? seconds : FULL_LOCK_SECONDS);
      return;
    }

    if (response.status >= 500) return stumble();
    if (!response.ok) return refuse();

    const result = (await response.json().catch(() => ({}))) as {
      intro?: boolean;
      sound?: boolean;
    };
    const audio = audioRef.current;
    audioRef.current = null;
    const input = inputRef.current;

    if (result.intro !== true || !input) {
      releaseAudio(audio);
      router.refresh();
      return;
    }

    // The first entry: the intro (PLAN.md section 7.3). It covers the screen,
    // the app is put in underneath, and the intro ends inside it.
    const sound = result.sound !== false;
    if (!sound) releaseAudio(audio);
    const field = dotsRect(input);
    input.blur();
    input.style.color = "transparent"; // the intro draws the dots from here on
    const intro = runIntro({
      field,
      length: key.length,
      sound,
      audio: sound ? audio : null,
      onCovered: () => router.refresh(),
      findTarget: findAppWordmark,
      findParts: findAppParts,
    });
    void intro.finished.then(() => fetch("/api/intro-seen", { method: "POST" }).catch(() => {}));
  }

  return (
    <main className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-black px-6">
      <UralMark className="h-10 w-auto text-fg" />

      <form onSubmit={submit} method="post" className="mt-10 w-[280px] max-w-full" noValidate>
        <div
          data-wrong={wrong || undefined}
          data-shake={shake || undefined}
          className="entry-field flex h-12 items-center rounded-full border border-line-strong bg-black pl-5 pr-1 transition-colors duration-300 focus-within:border-fg/70 data-[wrong]:border-danger"
        >
          <input
            ref={inputRef}
            type="password"
            name="key"
            placeholder="key"
            aria-label="key"
            aria-invalid={wrong || undefined}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            disabled={!usable}
            maxLength={200}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-muted disabled:opacity-40"
          />
          <button
            type="submit"
            aria-label="enter"
            disabled={!usable || busy}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-fg transition-opacity disabled:opacity-30"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-raised">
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
            </span>
          </button>
        </div>

        {/* The lockout line: drains over the time that is left. */}
        <div className="mx-5 mt-3 h-px" aria-hidden="true">
          {locked && (
            <div
              key={lock}
              className="entry-drain h-px bg-fg/70"
              style={
                {
                  "--drain-from": Math.min(1, lock / FULL_LOCK_SECONDS),
                  animationDuration: `${lock}s`,
                } as React.CSSProperties
              }
            />
          )}
        </div>
      </form>
    </main>
  );
}
