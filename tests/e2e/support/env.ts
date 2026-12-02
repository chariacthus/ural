/*
 * What the suite and the server under test agree on.
 *
 * Every value here is a throwaway test value, not a secret. The server is
 * started with exactly these (see playwright.config.ts), so the suite does not
 * depend on what a local .env.local happens to hold.
 */

export const PORT = Number(process.env.E2E_PORT ?? 3210);

// "localhost", not 127.0.0.1: the session cookie is Secure, and browsers
// accept Secure cookies over plain http only on localhost.
export const BASE_URL = `http://localhost:${PORT}`;

/** The stand-ins for OpenRouter and Tavily listen next to the server. */
export const OPENROUTER_PORT = PORT + 1;
export const TAVILY_PORT = PORT + 2;

export const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54330/ural_test_e2e";

/** At least 32 characters, as the server requires. */
export const SESSION_PEPPER = "e2e-pepper-not-a-secret-0123456789abcdef";

/** The key of the test's own admin person, put into the database by the tests. */
export const OWNER_KEY = "e2e-owner-key-not-a-secret";

/** The key everyone uses: OWNER_KEY in the server's settings. It gives every device a new space. */
export const SITE_KEY = "e2e-site-key-not-a-secret";

/** The environment of the server under test. Explicit values beat .env.local. */
export const SERVER_ENV: Record<string, string> = {
  // The session cookie is only Secure in a production build.
  NODE_ENV: "production",
  DATABASE_URL,
  // A local Postgres, whatever the URL looks like.
  DATABASE_DRIVER: "pg",
  SESSION_PEPPER,
  OWNER_KEY: SITE_KEY,
  // The model and search services are local stand-ins (tests/mocks): no test
  // ever reaches the real ones.
  OPENROUTER_API_KEY: "e2e-openrouter-key-not-a-secret",
  OPENROUTER_BASE_URL: `http://127.0.0.1:${OPENROUTER_PORT}/api/v1`,
  TAVILY_API_KEY: "e2e-tavily-key-not-a-secret",
  TAVILY_BASE_URL: `http://127.0.0.1:${TAVILY_PORT}`,
};

/** What the first-boot check in global-setup.ts saw; read by first-boot.api.e2e.ts. */
export const FIRST_BOOT_ENV = "URAL_E2E_FIRST_BOOT";
