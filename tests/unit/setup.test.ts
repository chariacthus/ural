import { beforeEach, describe, expect, test, vi } from "vitest";
import { GET } from "@/app/api/setup/route";
import { resetSetupCheck, setupReport } from "@/lib/setup";
import { emptyDatabase } from "./helpers/db";
import { addAdmin, addPerson } from "./helpers/people";
import { apiRequest, noParams } from "./helpers/requests";
import { TEST_PEPPER, testDatabaseUrl } from "./setup/test-env";

/*
 * The first-time setup check (lib/setup.ts, GET /api/setup). It tells the
 * owner in plain words what is still missing, never shows a value, and stops
 * answering once an admin exists.
 */

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const OWNER_KEY = "a-long-enough-owner-key";
const OPENROUTER_KEY = "sk-or-test-not-a-real-key-000111222";
const TAVILY_KEY = "tvly-test-not-a-real-key-333444";

/** Everything the site needs, set to throwaway values. */
function everythingSet(): void {
  vi.stubEnv("OWNER_KEY", OWNER_KEY);
  vi.stubEnv("OPENROUTER_API_KEY", OPENROUTER_KEY);
  vi.stubEnv("TAVILY_API_KEY", TAVILY_KEY);
}

async function report(): Promise<string> {
  resetSetupCheck();
  const text = await setupReport();
  expect(text).not.toBeNull();
  return text!;
}

const line = (text: string, name: string) => text.split("\n").find((row) => row.includes(`${name}:`)) ?? "";

beforeEach(async () => {
  await emptyDatabase();
  resetSetupCheck();
});

describe("before the first entry", () => {
  test("with everything in place it says so, and tells the owner to enter", async () => {
    everythingSet();

    const text = await report();

    for (const name of ["database", "SESSION_PEPPER", "OWNER_KEY", "OPENROUTER_API_KEY", "TAVILY_API_KEY"]) {
      expect(line(text, name)).toMatch(/^ok /);
    }
    expect(text).toContain("Everything needed is in place");
    expect(text).not.toMatch(/MISSING|PROBLEM/);
  });

  test("it never shows a value: not a key, not the pepper, not the database's address", async () => {
    everythingSet();

    const text = await report();

    for (const secret of [OWNER_KEY, OPENROUTER_KEY, TAVILY_KEY, TEST_PEPPER, testDatabaseUrl()]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/postgres:\/\/|127\.0\.0\.1|sk-or-|tvly-/);
  });

  test("the name is written in lowercase", async () => {
    const text = await report();
    expect(text.startsWith("ural setup check")).toBe(true);
    expect(text).not.toMatch(/Ural|URAL/);
  });

  test.each(["SESSION_PEPPER", "OWNER_KEY", "OPENROUTER_API_KEY"])(
    "a missing %s is named as missing, and the site is not called ready",
    async (name) => {
      everythingSet();
      vi.stubEnv(name, "");

      const text = await report();

      expect(line(text, name)).toMatch(/^MISSING /);
      expect(text).not.toContain("Everything needed is in place");
      expect(text).toContain("Redeploy");
    },
  );

  test("a missing TAVILY_API_KEY is only a note: everything else works without it", async () => {
    everythingSet();
    vi.stubEnv("TAVILY_API_KEY", "");

    const text = await report();

    expect(line(text, "TAVILY_API_KEY")).toMatch(/^optional /);
    expect(text).toContain("Everything needed is in place");
  });

  test("a pepper that is too short is a problem, and its length is not given away", async () => {
    everythingSet();
    vi.stubEnv("SESSION_PEPPER", "only-nineteen-chars");

    const text = await report();

    expect(line(text, "SESSION_PEPPER")).toMatch(/^PROBLEM .*too short/);
    expect(text).not.toContain("19");
    expect(text).not.toContain("only-nineteen-chars");
  });

  test("an owner key that is too short is a problem", async () => {
    everythingSet();
    vi.stubEnv("OWNER_KEY", "short");

    expect(line(await report(), "OWNER_KEY")).toMatch(/^PROBLEM .*too short/);
  });

  test("without a database it says that none is connected, and how to connect one", async () => {
    everythingSet();
    vi.stubEnv("DATABASE_URL", "");

    const text = await report();

    expect(line(text, "database")).toMatch(/^MISSING .*Neon/);
    expect(text).not.toContain("Everything needed is in place");
  });

  test("people who are not admins do not switch it off", async () => {
    everythingSet();
    await addPerson();

    expect(await report()).toContain("ural setup check");
  });

  test("a reading is reused for a few seconds, so reloading cannot keep the database busy", async () => {
    everythingSet();
    const first = await report();
    vi.stubEnv("OWNER_KEY", "");

    // Not reset in between: the second call comes straight after the first.
    expect(await setupReport()).toBe(first);
  });
});

describe("once an admin exists", () => {
  test("the check no longer answers", async () => {
    everythingSet();
    await addAdmin();

    expect(await setupReport()).toBeNull();
  });

  test("and it stays off, whatever happens to the settings afterwards", async () => {
    everythingSet();
    await addAdmin();
    expect(await setupReport()).toBeNull();

    vi.stubEnv("OWNER_KEY", "");
    vi.stubEnv("DATABASE_URL", "");

    expect(await setupReport()).toBeNull();
  });
});

describe("GET /api/setup", () => {
  const get = () => GET(apiRequest("/api/setup"), noParams());

  test("answers with plain text that is never cached or indexed", async () => {
    everythingSet();

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(await response.text()).toContain("ural setup check");
  });

  test("is a 404 with nothing in it once an admin exists", async () => {
    everythingSet();
    await addAdmin();

    const response = await get();

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });
});
