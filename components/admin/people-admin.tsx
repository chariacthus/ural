"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import type { AdminPerson } from "@/lib/admin/people";

/*
 * The people list on the admin page (PLAN.md section 8.9): create a key,
 * rename, turn off and on. A new key is shown once, here, and never again.
 */

async function send<T>(url: string, method: "POST" | "PATCH", body: unknown): Promise<T | null> {
  try {
    const response = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** True in the browser, false while rendering on the server. */
function useIsClient(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/** A date in the viewer's own time zone (plain UTC date until the page is live). */
function When({ iso, empty }: { iso: string | null; empty: string }) {
  const isClient = useIsClient();
  if (!iso) return <span>{empty}</span>;
  const text = isClient
    ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : iso.slice(0, 10);
  return <time dateTime={iso}>{text}</time>;
}

export function PeopleAdmin({ initial }: { initial: AdminPerson[] }) {
  const [people, setPeople] = useState(initial);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function replace(person: AdminPerson) {
    setPeople((list) => list.map((p) => (p.id === person.id ? person : p)));
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    const result = await send<{ person: AdminPerson; key: string }>(
      "/api/admin/people",
      "POST",
      { name: trimmed },
    );
    setCreating(false);
    if (!result) return setError("That didn't work. Try again.");
    setPeople((list) => [...list, result.person]);
    setCreated({ name: result.person.name, key: result.key });
    setCopied(false);
    setName("");
  }

  async function change(id: string, body: { name?: string; active?: boolean }) {
    setPending(id);
    setError(null);
    const result = await send<{ person: AdminPerson }>(`/api/admin/people/${id}`, "PATCH", body);
    setPending(null);
    if (!result) return setError("That didn't work. Try again.");
    replace(result.person);
    setRenaming(null);
  }

  async function copy(key: string) {
    try {
      await navigator.clipboard.writeText(key);
      setCopied(true);
    } catch {
      setCopied(false);
      setError("Couldn't copy. Select the key and copy it by hand.");
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="new-person">
        <h2 id="new-person" className="text-base font-semibold">
          New person
        </h2>
        <form onSubmit={create} className="mt-3 flex flex-wrap gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            aria-label="Name of the new person"
            maxLength={60}
            autoComplete="off"
            className="h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-surface px-4 text-fg placeholder:text-muted sm:h-10"
          />
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="h-11 rounded-full bg-fg px-5 text-sm font-semibold text-canvas disabled:opacity-40 sm:h-10"
          >
            {creating ? "Creating…" : "Create key"}
          </button>
        </form>

        {created && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-line-strong bg-surface p-4"
          >
            <p className="text-sm text-muted">
              Key for <span className="text-fg">{created.name}</span>. It is shown once: copy
              it now and send it to them.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 select-all break-all rounded-lg bg-canvas px-3 py-2 font-mono text-sm">
                {created.key}
              </code>
              <button
                type="button"
                onClick={() => copy(created.key)}
                className="h-11 rounded-full bg-raised px-4 text-sm font-medium sm:h-9"
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => setCreated(null)}
                className="h-11 rounded-full px-4 text-sm text-muted hover:bg-raised sm:h-9"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </section>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <section aria-labelledby="people">
        <h2 id="people" className="text-base font-semibold">
          People
        </h2>
        <ul className="mt-3 flex flex-col gap-2">
          {people.map((person) => {
            const busy = pending === person.id;
            const editing = renaming?.id === person.id;
            return (
              <li
                key={person.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-surface px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  {editing ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        const next = renaming.name.trim();
                        if (next) change(person.id, { name: next });
                      }}
                      className="flex flex-wrap gap-2"
                    >
                      <input
                        value={renaming.name}
                        onChange={(event) =>
                          setRenaming({ id: person.id, name: event.target.value })
                        }
                        aria-label={`New name for ${person.name}`}
                        maxLength={60}
                        autoFocus
                        autoComplete="off"
                        className="h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-canvas px-4 text-fg sm:h-9"
                      />
                      <button
                        type="submit"
                        disabled={busy || !renaming.name.trim()}
                        className="h-11 rounded-full bg-fg px-4 text-sm font-semibold text-canvas disabled:opacity-40 sm:h-9"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenaming(null)}
                        className="h-11 rounded-full px-4 text-sm text-muted hover:bg-raised sm:h-9"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <p className="flex items-center gap-2 font-medium">
                        <span className="truncate">{person.name}</span>
                        {person.isAdmin && (
                          <span className="rounded-full bg-raised px-2 py-0.5 text-xs text-muted">
                            admin
                          </span>
                        )}
                        {!person.active && (
                          <span className="rounded-full bg-raised px-2 py-0.5 text-xs text-muted">
                            off
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-sm text-muted">
                        Created <When iso={person.createdAt} empty="" /> · Last active{" "}
                        <When iso={person.lastSeenAt} empty="never" />
                      </p>
                    </>
                  )}
                </div>

                {!editing && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRenaming({ id: person.id, name: person.name })}
                      className="h-11 rounded-full px-4 text-sm hover:bg-raised sm:h-9"
                    >
                      Rename
                    </button>
                    {!person.isAdmin && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={person.active}
                        aria-label={`${person.name} can enter`}
                        disabled={busy}
                        onClick={() => change(person.id, { active: !person.active })}
                        className="flex h-11 items-center disabled:opacity-40"
                      >
                        <span
                          className={`flex h-6 w-11 items-center rounded-full px-0.5 transition-colors ${
                            person.active ? "bg-fg" : "bg-line-strong"
                          }`}
                        >
                          <span
                            className={`size-5 rounded-full transition-transform ${
                              person.active ? "translate-x-5 bg-canvas" : "bg-muted"
                            }`}
                          />
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
