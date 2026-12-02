import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import type { TestProject } from "vitest/node";
import { describeDatabase, testDatabaseUrl } from "./test-env";

/*
 * Runs once, before any test file: brings the test database up to date by
 * applying the migrations in ./drizzle. An empty database gets the whole
 * schema; an up-to-date one is left alone.
 */
export default async function setup(project: TestProject): Promise<void> {
  const url = testDatabaseUrl();
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: resolve(project.config.root, "drizzle"),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not prepare the test database at ${describeDatabase(url)} (${reason}). ` +
        "Start a local one with scripts/local-db.sh start, or set TEST_DATABASE_URL.",
    );
  } finally {
    await pool.end();
  }
}
