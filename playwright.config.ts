import { defineConfig } from "@playwright/test";
import { BASE_URL, OPENROUTER_PORT, PORT, SERVER_ENV, TAVILY_PORT } from "./tests/e2e/support/env";

/*
 * End-to-end tests: a real browser against a production build.
 *
 *   npm run test:e2e
 *
 * Needs a Postgres to test against. TEST_DATABASE_URL names it (default:
 * postgres://postgres@127.0.0.1:54330/ural_test_e2e, see scripts/local-db.sh);
 * the database may be empty, and everything in it is deleted. E2E_PORT picks
 * the port (default 3210). E2E_CHROMIUM_PATH points at a Chromium binary if
 * Playwright's own is not installed.
 */

const chromiumPath = process.env.E2E_CHROMIUM_PATH;

/** Tests that never open a page: once is enough, so the phone project skips them. */
const API_ONLY = /\.api\.e2e\.ts$/;
/** Tests about phone-sized screens only. */
const PHONE_ONLY = /phone\.e2e\.ts$/;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /\.e2e\.ts$/,
  globalSetup: "./tests/e2e/global-setup.ts",

  // One server and one database are shared, so tests run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  timeout: 30_000,
  expect: { timeout: 5_000 },

  use: {
    baseURL: BASE_URL,
    browserName: "chromium",
    trace: "off",
    // The shake is part of the spec, so motion must be allowed.
    reducedMotion: "no-preference",
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },

  projects: [
    {
      name: "desktop",
      testIgnore: PHONE_ONLY,
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: "phone",
      testIgnore: API_ONLY,
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],

  webServer: [
    // Stand-ins for OpenRouter and Tavily: the tests never reach the real services.
    {
      command: `node tests/mocks/openrouter-server.mjs --port ${OPENROUTER_PORT}`,
      url: `http://127.0.0.1:${OPENROUTER_PORT}/api/v1/models`,
      reuseExistingServer: false,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: `node tests/mocks/tavily-server.mjs --port ${TAVILY_PORT}`,
      port: TAVILY_PORT,
      reuseExistingServer: false,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: `npm run build && npm run start -- --port ${PORT}`,
      // A static file: ready as soon as the server listens, before the database
      // has its tables (global setup creates them after the server is up).
      url: `${BASE_URL}/ural-icon.svg`,
      // Always a fresh server: the first-boot test needs to see a first boot.
      reuseExistingServer: false,
      timeout: 300_000,
      env: SERVER_ENV,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
