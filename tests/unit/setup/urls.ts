/** The test database. Override with TEST_DATABASE_URL. Never point this at real data: tests empty every table. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54330/ural_test";
