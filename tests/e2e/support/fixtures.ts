import { createHash } from "node:crypto";
import {
  test as base,
  expect,
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  type Cookie,
  type Page,
} from "@playwright/test";
import { closeDb, resetDatabase } from "./db";
import { BASE_URL, OPENROUTER_PORT, TAVILY_PORT } from "./env";

/*
 * The `test` every spec file imports. On top of Playwright's own it gives
 * each test an empty database (owner only) and its own fake address, so the
 * entry rate limit of one test can never reach another.
 */

/** The stand-ins for OpenRouter and Tavily forget what earlier tests asked of them. */
async function resetStandIns(): Promise<void> {
  await Promise.all(
    [OPENROUTER_PORT, TAVILY_PORT].map((port) =>
      fetch(`http://127.0.0.1:${port}/__mock/reset`, { method: "POST" }),
    ),
  );
}

/**
 * The headers the hosting platform puts the caller's address in. The server
 * reads x-real-ip first and x-forwarded-for second, so a test sets both.
 */
export function fromAddress(ip: string): Record<string, string> {
  return { "x-real-ip": ip, "x-forwarded-for": ip };
}

/** A made-up address in 10.0.0.0/8, always the same for the same seed. */
export function fakeIp(seed: string): string {
  const [a, b, c] = createHash("sha256").update(seed).digest();
  return `10.${a}.${b}.${(c % 254) + 1}`;
}

type OtherBrowser = {
  /** Its address; by default one that nothing else in the test uses. */
  ip?: string;
  /** Cookies it starts with, as a browser that was closed and opened again. */
  cookies?: Cookie[];
};

type Fixtures = {
  /** The address this test's browser appears to come from. */
  ip: string;
  cleanDatabase: void;
  /** Opens a separate browser: another person, or another device. */
  openBrowser: (options?: OtherBrowser) => Promise<Page>;
};

type WorkerFixtures = {
  databaseConnection: void;
};

export const test = base.extend<Fixtures, WorkerFixtures>({
  databaseConnection: [
    async ({}, provide) => {
      await provide();
      await closeDb();
    },
    { scope: "worker", auto: true },
  ],

  cleanDatabase: [
    async ({}, provide) => {
      await Promise.all([resetDatabase(), resetStandIns()]);
      await provide();
    },
    { auto: true },
  ],

  ip: async ({}, provide, testInfo) => {
    await provide(fakeIp(`${testInfo.project.name} ${testInfo.testId} ${testInfo.retry}`));
  },

  // The server takes the caller's address from these headers when they are there.
  extraHTTPHeaders: async ({ ip }, provide) => {
    await provide(fromAddress(ip));
  },

  openBrowser: async ({ browser, ip }, provide) => {
    const opened: BrowserContext[] = [];
    await provide(async (options = {}) => {
      const context = await browser.newContext({
        extraHTTPHeaders: fromAddress(options.ip ?? fakeIp(`${ip} browser ${opened.length + 1}`)),
        storageState: options.cookies ? { cookies: options.cookies, origins: [] } : undefined,
      });
      opened.push(context);
      return context.newPage();
    });
    await Promise.all(opened.map((context) => context.close()));
  },
});

export { expect };

/** What a request from one of our own pages carries (PLAN.md 7.1: Origin is checked). */
export const SAME_ORIGIN = { origin: BASE_URL };

/** POST /api/enter as our own page would send it, without using the screen. */
export function enter(api: APIRequestContext, key: string): Promise<APIResponse> {
  return api.post("/api/enter", { data: { key }, headers: SAME_ORIGIN });
}

/**
 * Signs in with a key. Pass `page.request` to sign that page's browser in, or
 * the `request` fixture for a client without a browser.
 */
export async function signIn(api: APIRequestContext, key: string): Promise<void> {
  const response = await enter(api, key);
  expect(response.status(), "signing in").toBe(200);
}

/** Five wrong keys from this client's address: entry is now locked for it (PLAN.md 7.1). */
export async function lockOut(api: APIRequestContext): Promise<APIResponse> {
  let answer = await enter(api, "wrong-key-1");
  for (let attempt = 2; attempt <= 5; attempt++) {
    answer = await enter(api, `wrong-key-${attempt}`);
  }
  expect(answer.status(), "the fifth wrong key").toBe(429);
  return answer;
}

/** The Set-Cookie headers of a response, one per cookie. */
export function setCookies(headers: { name: string; value: string }[]): string[] {
  return headers
    .filter((header) => header.name.toLowerCase() === "set-cookie")
    .flatMap((header) => header.value.split("\n"));
}
