import { describe, expect, test, vi } from "vitest";
import { env } from "@/lib/env";
import { readProjectFile } from "./helpers/files";
import { TEST_PEPPER } from "./setup/test-env";

/*
 * PLAN.md 4: the five environment variables, and ".env.example with names
 * only". lib/env.ts is the one place the server reads them.
 */

const PLAN_VARIABLES = [
  "DATABASE_URL",
  "OPENROUTER_API_KEY",
  "OWNER_KEY",
  "SESSION_PEPPER",
  "TAVILY_API_KEY",
];

/** The assignments in .env.example: name and whatever follows the "=". */
function exampleEntries(): Array<{ name: string; value: string }> {
  return readProjectFile(".env.example")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [name, ...rest] = line.split("=");
      return { name: name.trim(), value: rest.join("=").trim() };
    });
}

/**
 * Runs `action` with an empty environment and returns the names of the
 * variables it asked for. With nothing set, every fallback is asked for too.
 */
async function variablesReadBy(action: () => unknown): Promise<string[]> {
  const asked = new Set<string>();
  const real = process.env;
  process.env = new Proxy({} as NodeJS.ProcessEnv, {
    get(target, name, receiver) {
      if (typeof name === "string") asked.add(name);
      return Reflect.get(target, name, receiver);
    },
    has(target, name) {
      if (typeof name === "string") asked.add(name);
      return Reflect.has(target, name);
    },
  });
  try {
    await action();
  } finally {
    process.env = real;
  }
  return [...asked].sort();
}

/** Reads every setting lib/env.ts offers; a missing one throws, which is fine here. */
function readEverySetting(settings: Record<string, unknown>): void {
  for (const name of Object.keys(settings)) {
    try {
      void settings[name];
    } catch {
      // Missing on purpose.
    }
  }
}

describe(".env.example and lib/env.ts agree", () => {
  test("the names in .env.example are exactly the variables lib/env.ts reads", async () => {
    const read = await variablesReadBy(() => readEverySetting(env));
    const listed = exampleEntries().map((entry) => entry.name).sort();

    expect(listed).toEqual(read);
  });

  test("they are the five variables of PLAN.md section 4", async () => {
    expect(exampleEntries().map((entry) => entry.name).sort()).toEqual(PLAN_VARIABLES);
    expect(await variablesReadBy(() => readEverySetting(env))).toEqual(PLAN_VARIABLES);
  });

  test(".env.example lists each name once and holds no values", () => {
    const entries = exampleEntries();

    expect(new Set(entries.map((entry) => entry.name)).size).toBe(entries.length);
    for (const entry of entries) {
      expect(entry.name).toMatch(/^[A-Z][A-Z0-9_]*$/);
      expect(entry.value).toBe("");
    }
  });
});

describe("lib/env.ts reads the environment only when a value is needed", () => {
  test("importing it reads nothing, so `next build` works without the variables", async () => {
    const read = await variablesReadBy(async () => {
      vi.resetModules();
      await import("@/lib/env");
    });

    expect(read).toEqual([]);
  });

  test("a value is read at the moment of use, not remembered", () => {
    vi.stubEnv("OPENROUTER_API_KEY", "first-test-value");
    expect(env.OPENROUTER_API_KEY).toBe("first-test-value");

    vi.stubEnv("OPENROUTER_API_KEY", "second-test-value");
    expect(env.OPENROUTER_API_KEY).toBe("second-test-value");
  });

  test.each(["DATABASE_URL", "SESSION_PEPPER", "OPENROUTER_API_KEY", "TAVILY_API_KEY"] as const)(
    "%s is required: using it while it is missing or empty fails loudly, naming the variable",
    (name) => {
      vi.stubEnv(name, undefined);
      expect(() => env[name]).toThrow(name);

      vi.stubEnv(name, "");
      expect(() => env[name]).toThrow(name);
    },
  );

  test("OWNER_KEY is optional: missing or empty means there is none", () => {
    vi.stubEnv("OWNER_KEY", undefined);
    expect(env.OWNER_KEY).toBeUndefined();

    vi.stubEnv("OWNER_KEY", "");
    expect(env.OWNER_KEY).toBeUndefined();

    vi.stubEnv("OWNER_KEY", "the owner's own test key");
    expect(env.OWNER_KEY).toBe("the owner's own test key");
  });
});

describe("SESSION_PEPPER (PLAN.md 4: 32+ random bytes)", () => {
  test("a pepper of 32 characters or more is accepted", () => {
    expect(env.SESSION_PEPPER).toBe(TEST_PEPPER);

    vi.stubEnv("SESSION_PEPPER", "p".repeat(32));
    expect(env.SESSION_PEPPER).toBe("p".repeat(32));
  });

  test("a shorter pepper is refused, and the error does not quote it", () => {
    const weak = "short-test-pepper";
    vi.stubEnv("SESSION_PEPPER", weak);

    let message = "";
    try {
      void env.SESSION_PEPPER;
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain("SESSION_PEPPER");
    expect(message).not.toContain(weak);
  });
});
