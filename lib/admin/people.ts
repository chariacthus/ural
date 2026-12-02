import "server-only";
import { asc, eq } from "drizzle-orm";
import { generateKey, hashKey } from "@/lib/auth/keys";
import { revokeSessions } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";

/*
 * What the admin can do with people (PLAN.md section 8.9): list them, create
 * one with a new key, rename, turn off and on. Keys are never readable again
 * after creation: only their hash is stored.
 */

/** A person as the admin page shows them. Dates are ISO strings. */
export type AdminPerson = {
  id: string;
  name: string;
  isAdmin: boolean;
  active: boolean;
  createdAt: string;
  lastSeenAt: string | null;
};

const columns = {
  id: people.id,
  name: people.name,
  isAdmin: people.isAdmin,
  active: people.active,
  createdAt: people.createdAt,
  lastSeenAt: people.lastSeenAt,
};

type Row = {
  id: string;
  name: string;
  isAdmin: boolean;
  active: boolean;
  createdAt: Date;
  lastSeenAt: Date | null;
};

function present(row: Row): AdminPerson {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  };
}

export async function listPeople(): Promise<AdminPerson[]> {
  const rows = await getDb().select(columns).from(people).orderBy(asc(people.createdAt));
  return rows.map(present);
}

/** Creates a person and returns their key. This is the only time it exists in readable form. */
export async function createPerson(name: string): Promise<{ person: AdminPerson; key: string }> {
  const key = generateKey();
  const [row] = await getDb()
    .insert(people)
    .values({ name, keyHash: hashKey(key) })
    .returning(columns);
  return { person: present(row), key };
}

export type PersonChange = { name?: string; active?: boolean };

export type ChangeResult =
  | { ok: true; person: AdminPerson }
  | { ok: false; reason: "not-found" | "is-admin" };

/**
 * Renames a person or turns them on or off. Turning someone off ends all
 * their sessions, so they are logged out at once, and those sessions stay
 * dead if the person is turned on again. Admins cannot be turned off: the
 * site must always have someone who can manage it.
 */
export async function changePerson(id: string, change: PersonChange): Promise<ChangeResult> {
  const db = getDb();

  const [existing] = await db.select(columns).from(people).where(eq(people.id, id)).limit(1);
  if (!existing) return { ok: false, reason: "not-found" };
  if (change.active === false && existing.isAdmin) return { ok: false, reason: "is-admin" };

  const set: { name?: string; active?: boolean } = {};
  if (change.name !== undefined) set.name = change.name;
  if (change.active !== undefined) set.active = change.active;
  if (Object.keys(set).length === 0) return { ok: true, person: present(existing) };

  // Sessions end BEFORE the switch moves. Turning a person off logs them out
  // everywhere; turning them back on must never revive a session that an
  // earlier, half-finished change left behind.
  const turningOff = change.active === false;
  const turningOn = change.active === true && !existing.active;
  if (turningOff || turningOn) await revokeSessions(id);

  const [row] = await db.update(people).set(set).where(eq(people.id, id)).returning(columns);
  if (!row) return { ok: false, reason: "not-found" };

  return { ok: true, person: present(row) };
}
