import { SESSION_COOKIE } from "@/lib/auth/cookie";

/*
 * Stand-ins for the parts of Next.js that only exist inside a running server,
 * so tests can call route handlers directly. A test file switches them on
 * with:
 *
 *   vi.mock("next/headers", async () => (await import("./next-fakes")).nextHeaders);
 *   vi.mock("next/server", async (original) =>
 *     (await import("./next-fakes")).nextServer(await original<typeof import("next/server")>()),
 *   );
 */

/** The browser making the requests: it is signed in when it holds a session token. */
export const browser: { sessionToken: string | null } = { sessionToken: null };

export const nextHeaders = {
  async cookies() {
    return {
      get(name: string) {
        if (name !== SESSION_COOKIE || browser.sessionToken === null) return undefined;
        return { name, value: browser.sessionToken };
      },
    };
  },
};

type AfterCallback = () => unknown;

const afterCallbacks: AfterCallback[] = [];

/** next/server with `connection()` answering at once and `after()` collecting its callbacks. */
export function nextServer<T extends object>(original: T) {
  return {
    ...original,
    async connection() {},
    after(callback: AfterCallback) {
      afterCallbacks.push(callback);
    },
  };
}

/** How many `after()` callbacks are waiting to run. */
export function pendingAfterCallbacks(): number {
  return afterCallbacks.length;
}

/** Runs what Next.js would run once the response has ended. */
export async function runAfterCallbacks(): Promise<void> {
  for (const callback of afterCallbacks.splice(0)) await callback();
}

/** Forgets the browser's session and any callbacks a previous test left behind. */
export function resetNextFakes(): void {
  browser.sessionToken = null;
  afterCallbacks.length = 0;
}
