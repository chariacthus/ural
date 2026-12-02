import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { testDatabaseUrl } from "../setup/test-env";

/*
 * The tests' own connection to the test database. Tests arrange and inspect
 * rows through it, so what they see does not depend on the code under test.
 */

let pool: Pool | undefined;
let db: NodePgDatabase | undefined;

export function testDb(): NodePgDatabase {
  if (!db) {
    pool = new Pool({ connectionString: testDatabaseUrl(), max: 2 });
    db = drizzle({ client: pool });
  }
  return db;
}

/**
 * Empties every table. Each database test file calls this in `beforeEach`,
 * so a test never sees rows left by another one. Deleting people also
 * deletes their sessions, chats, messages and memories (foreign keys).
 */
export async function emptyDatabase(): Promise<void> {
  testDb();
  await pool!.query("delete from entry_attempts; delete from usage; delete from people;");
}

/** Closes the tests' connection. Called once per test file (setup/env.ts). */
export async function closeTestDb(): Promise<void> {
  const open = pool;
  pool = undefined;
  db = undefined;
  await open?.end();
}
