"use client";

import { useState } from "react";
import Link from "next/link";
import { useApp } from "@/components/app/app-context";
import { findAppParts, findAppWordmark, runIntro, unlockAudio } from "@/components/intro";
import { sendJson } from "@/lib/client/api";

/*
 * Settings (PLAN.md section 8.7): replay the intro, sound on or off, and
 * delete all my chats and memory, with a confirm step inside the app.
 */

type Deleting = "idle" | "confirm" | "working" | "done" | "failed";

export function SettingsPanel({ soundOn }: { soundOn: boolean }) {
  const { refreshChats } = useApp();
  const [sound, setSound] = useState(soundOn);
  const [soundFailed, setSoundFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [deleting, setDeleting] = useState<Deleting>("idle");

  async function toggleSound() {
    const next = !sound;
    setSound(next);
    setSoundFailed(false);
    try {
      await sendJson("/api/settings", "PATCH", { soundOn: next });
    } catch {
      setSound(!next);
      setSoundFailed(true);
    }
  }

  function replay() {
    if (playing) return;
    setPlaying(true);
    const intro = runIntro({
      field: null,
      length: 0,
      sound,
      // Made inside this click, so the browser lets the sound play.
      audio: sound ? unlockAudio() : null,
      findTarget: findAppWordmark,
      findParts: findAppParts,
    });
    void intro.finished.then(() => setPlaying(false));
  }

  async function deleteEverything() {
    setDeleting("working");
    try {
      await sendJson("/api/my-data", "DELETE");
      await refreshChats();
      setDeleting("done");
    } catch {
      setDeleting("failed");
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-3">
      <section className="flex items-center gap-4 rounded-2xl bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id="sound-label" className="font-medium">
            Sound
          </h2>
          <p className="text-sm text-muted">The low tone that plays with the intro.</p>
          {soundFailed && (
            <p role="alert" className="mt-1 text-sm text-danger">
              That didn&apos;t save. Try again.
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={sound}
          aria-labelledby="sound-label"
          onClick={() => void toggleSound()}
          className={`hit-44 relative h-7 w-12 shrink-0 rounded-full transition-colors ${sound ? "bg-fg" : "bg-line-strong"}`}
        >
          <span
            aria-hidden="true"
            className={`absolute top-1 left-1 size-5 rounded-full transition-transform ${sound ? "translate-x-5 bg-canvas" : "bg-muted"}`}
          />
        </button>
      </section>

      <section className="flex items-center gap-4 rounded-2xl bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Intro</h2>
          <p className="text-sm text-muted">Watch the opening again. Escape skips it.</p>
        </div>
        <button
          type="button"
          onClick={replay}
          disabled={playing}
          className="h-10 shrink-0 rounded-full bg-raised px-4 pointer-coarse:h-11 text-sm font-medium hover:bg-line-strong disabled:opacity-50"
        >
          Replay intro
        </button>
      </section>

      <section className="rounded-2xl bg-surface px-4 py-3">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">Memory</h2>
            <p className="text-sm text-muted">What ural remembers about you.</p>
          </div>
          <Link
            href="/memory"
            className="flex h-10 shrink-0 items-center rounded-full bg-raised px-4 pointer-coarse:h-11 text-sm font-medium hover:bg-line-strong"
          >
            Open memory
          </Link>
        </div>
      </section>

      <section className="rounded-2xl bg-surface px-4 py-3">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">Delete all my chats and memory</h2>
            <p className="text-sm text-muted">
              Removes every chat and everything ural remembers about you. Your key keeps working.
            </p>
          </div>
          {(deleting === "idle" || deleting === "done" || deleting === "failed") && (
            <button
              type="button"
              onClick={() => setDeleting("confirm")}
              className="h-10 shrink-0 rounded-full border border-danger px-4 pointer-coarse:h-11 text-sm font-medium text-danger hover:bg-danger/10"
            >
              Delete…
            </button>
          )}
        </div>

        {(deleting === "confirm" || deleting === "working") && (
          <div
            role="alertdialog"
            aria-labelledby="delete-question"
            className="mt-3 rounded-xl border border-danger p-3"
          >
            <p id="delete-question">
              Delete every chat and all of ural&apos;s memory of you? This cannot be undone.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void deleteEverything()}
                disabled={deleting === "working"}
                className="h-10 rounded-full bg-danger px-4 pointer-coarse:h-11 text-sm font-semibold text-canvas disabled:opacity-50"
              >
                {deleting === "working" ? "Deleting…" : "Yes, delete everything"}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setDeleting("idle")}
                disabled={deleting === "working"}
                className="h-10 rounded-full bg-raised px-4 pointer-coarse:h-11 text-sm font-medium hover:bg-line-strong disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {deleting === "done" && (
          <p role="status" className="mt-3 text-sm text-muted">
            Done. Your chats and memory are deleted.
          </p>
        )}
        {deleting === "failed" && (
          <p role="alert" className="mt-3 text-sm text-danger">
            That didn&apos;t work. Nothing may have been deleted. Try again.
          </p>
        )}
      </section>

      <p className="mt-3">
        <Link href="/settings/about" className="hit-44 underline underline-offset-4">
          About and privacy
        </Link>
      </p>
    </div>
  );
}
