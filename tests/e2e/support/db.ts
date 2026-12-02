import { createHash, createHmac } from "node:crypto";
import { Pool } from "pg";
import { DATABASE_URL, OWNER_KEY, SESSION_PEPPER } from "./env";

/*
 * Direct access to the test database: to put it in a known state before each
 * test, to move its clocks, and to look at what the server really stored.
 */

let pool: Pool | undefined;

export function db(): Pool {
  return (pool ??= new Pool({ connectionString: DATABASE_URL, max: 2 }));
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

/** How PLAN.md section 5 says a key is stored: HMAC-SHA256 with the pepper. */
export function keyHash(key: string): string {
  return createHmac("sha256", SESSION_PEPPER).update(key, "utf8").digest("hex");
}

/** How PLAN.md section 7.2 says a session token is stored: its SHA-256. */
export function tokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Empties every table. The schema itself stays: drizzle keeps its migration
 * journal in its own schema, which is not touched.
 */
export async function emptyAllTables(): Promise<void> {
  const { rows } = await db().query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  if (rows.length === 0) return;
  const tables = rows.map((row) => `"public"."${row.tablename}"`).join(", ");
  await db().query(`truncate table ${tables} restart identity cascade`);
}

type NewPerson = {
  name: string;
  key: string;
  admin?: boolean;
  active?: boolean;
};

/** Adds a person the way the server would have stored them. Returns their id. */
export async function addPerson({ name, key, admin = false, active = true }: NewPerson) {
  // The intro counts as seen, so these tests keep going "straight to the app"
  // once the intro exists (milestone 5).
  const { rows } = await db().query<{ id: string }>(
    `insert into people (name, key_hash, is_admin, active, intro_seen_at)
     values ($1, $2, $3, $4, now()) returning id`,
    [name, keyHash(key), admin, active],
  );
  return rows[0].id;
}

/**
 * The state every test starts from: nothing but the owner.
 *
 * The owner is put back here because the server creates it from OWNER_KEY
 * only once per process (see first-boot.api.e2e.ts for that).
 */
export async function resetDatabase(): Promise<void> {
  await emptyAllTables();
  await addPerson({ name: "owner", key: OWNER_KEY, admin: true });
}

export type PersonRow = {
  id: string;
  name: string;
  key_hash: string;
  is_admin: boolean;
  active: boolean;
  created_at: Date;
  last_seen_at: Date | null;
};

export async function people(): Promise<PersonRow[]> {
  const { rows } = await db().query<PersonRow>("select * from people order by created_at, name");
  return rows;
}

export async function personNamed(name: string): Promise<PersonRow> {
  const found = (await people()).find((person) => person.name === name);
  if (!found) throw new Error(`No person named ${name} in the test database`);
  return found;
}

export type SessionRow = { person_id: string; token_hash: string; revoked_at: Date | null };

export async function sessions(): Promise<SessionRow[]> {
  const { rows } = await db().query<SessionRow>("select * from sessions order by created_at");
  return rows;
}

export type AttemptRow = { ip_hash: string; failures: number; locked_until: Date | null };

export async function entryAttempts(): Promise<AttemptRow[]> {
  const { rows } = await db().query<AttemptRow>("select * from entry_attempts");
  return rows;
}

/**
 * Makes the entry rate limit believe that time has passed, by moving its
 * timestamps back. Each test has the table to itself, so every row is moved.
 */
export async function rateLimitClockForward(seconds: number): Promise<void> {
  await db().query(
    `update entry_attempts
     set window_started_at = window_started_at - make_interval(secs => $1),
         locked_until = locked_until - make_interval(secs => $1)`,
    [seconds],
  );
}

/** Makes every session and visit look this many days old. */
export async function sessionsClockForward(days: number): Promise<void> {
  await db().query(
    `update sessions
     set created_at = created_at - make_interval(days => $1),
         last_seen_at = last_seen_at - make_interval(days => $1)`,
    [days],
  );
  await db().query(
    "update people set last_seen_at = last_seen_at - make_interval(days => $1)",
    [days],
  );
}

/**
 * Everything the database holds, as one text. Used to show that something
 * (a key, a token, an address) is not stored in readable form.
 */
export async function everythingStored(): Promise<string> {
  const { rows: tables } = await db().query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public' order by tablename",
  );
  const parts: string[] = [];
  for (const { tablename } of tables) {
    const { rows } = await db().query<{ row: string }>(
      `select row_to_json(t)::text as row from "public"."${tablename}" t`,
    );
    parts.push(...rows.map((row) => row.row));
  }
  return parts.join("\n");
}
