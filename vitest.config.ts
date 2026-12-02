import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("./", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // The same "@/..." imports the app uses.
      { find: /^@\//, replacement: root },
      // "server-only" throws outside Next.js; tests run server code directly.
      { find: /^server-only$/, replacement: `${root}tests/unit/setup/server-only.ts` },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    globalSetup: ["tests/unit/setup/global.ts"],
    setupFiles: ["tests/unit/setup/env.ts"],
    // Database tests share one database, so test files run one after another.
    fileParallelism: false,
  },
});
