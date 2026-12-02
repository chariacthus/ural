import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/*
 * Unit and database tests (tests/unit). Browser tests are Playwright's and
 * live elsewhere, so only tests/unit is collected here.
 *
 * Run with a local Postgres (scripts/local-db.sh start):
 *   npm test
 *   TEST_DATABASE_URL=postgres://... npm test
 */

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Next.js fails the build when "server-only" reaches the browser. In a
      // plain Node test run the real package always throws, so it is replaced
      // with an empty module.
      { find: /^server-only$/, replacement: fromRoot("./tests/unit/setup/server-only.ts") },
      // The "@/..." imports from tsconfig.json.
      { find: /^@\//, replacement: fromRoot("./") },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    globalSetup: ["tests/unit/setup/global-setup.ts"],
    setupFiles: ["tests/unit/setup/env.ts"],
    // The database tests share one database and empty its tables before each
    // test, so test files must run one after another.
    fileParallelism: false,
    // Every test starts with clean spies and with the environment variables
    // of setup/env.ts, whatever the test before it stubbed.
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
  },
});
