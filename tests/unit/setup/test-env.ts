/*
 * The values every test run uses. They are obvious throwaway values: nothing
 * here is, or looks like, a real secret.
 */

const DEFAULT_DATABASE_URL = "postgres://postgres@127.0.0.1:54330/ural_test";

/** At least 32 characters, as lib/env.ts demands of SESSION_PEPPER. */
export const TEST_PEPPER = "test-pepper-not-a-secret-0123456789abcdef";

/**
 * The database the tests use: TEST_DATABASE_URL, or the local default.
 *
 * The tests empty every table, so a database whose name does not say "test"
 * is refused: a mistyped URL must never wipe real data.
 */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL || DEFAULT_DATABASE_URL;
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!name.toLowerCase().includes("test")) {
    throw new Error(
      `Refusing to run the tests against the database "${name}": its name must contain "test".`,
    );
  }
  return url;
}

/** Where the database is, without credentials: safe to show in an error. */
export function describeDatabase(url: string): string {
  const { hostname, port, pathname } = new URL(url);
  return `${hostname}:${port || "5432"}${pathname}`;
}
