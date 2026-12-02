import { afterAll } from "vitest";
import { closeTestDb } from "../helpers/db";
import { TEST_PEPPER, testDatabaseUrl } from "./test-env";

/*
 * Runs before every test file. The code under test reads its settings from
 * the environment at the moment it needs them (lib/env.ts), so setting them
 * here is enough.
 *
 * Whatever the developer's shell or .env.local holds is replaced or removed:
 * a test run must never reach a real database or use a real key.
 */
process.env.DATABASE_URL = testDatabaseUrl();
// The test database is plain Postgres, whatever its host name looks like.
process.env.DATABASE_DRIVER = "pg";
process.env.SESSION_PEPPER = TEST_PEPPER;

// Tests that need one of these set it themselves with vi.stubEnv.
delete process.env.OWNER_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.TAVILY_API_KEY;

afterAll(closeTestDb);
