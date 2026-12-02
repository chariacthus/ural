import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "./urls";

/*
 * Direct access to the test database for arranging and inspecting data in
 * tests. Unlike the app's own connection, raw SQL is allowed here.
 */

let pool: Pool | undefined;

export function testPool(): Pool {
  return (pool ??= new Pool({ connectionString: TEST_DATABASE_URL, max: 2 }));
}

export function testDb() {
  return drizzle({ client: testPool() });
}

/** Empties every table. Call it in beforeEach of any test that touches the database. */
export async function resetDb(): Promise<void> {
  await testDb().execute(
    sql`truncate table messages, chats, memories, sessions, people, entry_attempts, usage restart identity cascade`,
  );
}
