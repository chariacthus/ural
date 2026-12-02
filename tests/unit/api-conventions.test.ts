import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase } from "./helpers/db";
import { addPerson, signIn } from "./helpers/people";
import { apiRequest, routeParams } from "./helpers/requests";

/*
 * Rules that hold for every API route (PLAN.md 7.1 and 10, CLAUDE.md), tried
 * on every route.ts found under app/api. A route added later is covered
 * without anyone remembering to write these tests for it.
 */

const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

/**
 * The only routes that someone who is not signed in may use: entering, and
 * the first-time setup check, which answers only until an admin exists and
 * never shows a value (tests/unit/setup.test.ts holds it to that).
 */
const PUBLIC = ["POST /api/enter", "GET /api/setup"];

/** The only routes that are not for every signed-in person: the admin's. */
const ADMIN_ONLY = /^\/api\/admin\//;

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"] as const;
type Method = (typeof METHODS)[number];
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

type Endpoint = {
  /** For test names, e.g. "PATCH /api/admin/people/[id]". */
  name: string;
  method: Method;
  /** The path with its [segments] as written. */
  pattern: string;
  /** The route module, given by its path under app/api without the extension. */
  module: string;
};

const apiFolder = new URL("../../app/api/", import.meta.url);

/** Every route.ts under app/api, as its folder path: "enter", "admin/people/[id]", ... */
function routeFolders(): string[] {
  return readdirSync(apiFolder, { recursive: true, encoding: "utf8" })
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => /(^|\/)route\.ts$/.test(file))
    .map((file) => file.replace(/\/?route\.ts$/, ""))
    .sort();
}

/** Imports a route module. The path is only known at run time, so Vite must not try to resolve it. */
const loadRoute = (folder: string): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ fileURLToPath(new URL(`${folder}/route.ts`, apiFolder)));

async function endpoints(): Promise<Endpoint[]> {
  const found: Endpoint[] = [];
  for (const folder of routeFolders()) {
    const exported = await loadRoute(folder);
    for (const method of METHODS) {
      if (typeof exported[method] !== "function") continue;
      const pattern = `/api/${folder}`;
      found.push({ name: `${method} ${pattern}`, method, pattern, module: folder });
    }
  }
  return found;
}

/** Calls an endpoint with every [segment] of its path filled with a fresh UUID. */
async function call(
  endpoint: Endpoint,
  options: { origin?: string | null } = {},
): Promise<Response> {
  const params: Record<string, string> = {};
  const path = endpoint.pattern.replace(/\[([^\]]+)\]/g, (_segment, name: string) => {
    params[name] = randomUUID();
    return params[name];
  });
  const handler = (await loadRoute(endpoint.module))[endpoint.method] as Handler;
  const method = endpoint.method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  return handler(apiRequest(path, { method, ...options }), routeParams(params));
}

async function expectEmpty(response: Response, status: number): Promise<void> {
  expect(response.status).toBe(status);
  expect(await response.text()).toBe("");
}

const all = await endpoints();
const changing = all.filter((endpoint) => !["GET", "HEAD", "OPTIONS"].includes(endpoint.method));
const guarded = all.filter((endpoint) => !PUBLIC.includes(endpoint.name));
const adminOnly = all.filter((endpoint) => ADMIN_ONLY.test(endpoint.pattern));

beforeEach(async () => {
  await emptyDatabase();
  browser.cookies = new CookieJar();
});

describe("every route.ts under app/api", () => {
  test("the routes of milestone 1 exist (PLAN.md 10)", () => {
    const names = all.map((endpoint) => endpoint.name);

    expect(names).toEqual(
      expect.arrayContaining([
        "POST /api/enter",
        "GET /api/admin/people",
        "POST /api/admin/people",
        "PATCH /api/admin/people/[id]",
      ]),
    );
  });

  test.each(routeFolders())(
    "app/api/%s/route.ts exports only HTTP methods and maxDuration",
    async (folder) => {
      const exported = Object.keys(await loadRoute(folder));

      expect(exported.length).toBeGreaterThan(0);
      for (const name of exported) expect([...METHODS, "maxDuration"]).toContain(name);
    },
  );
});

describe("every route that changes something checks the Origin header (PLAN.md 7.1)", () => {
  test.each(changing)("$name answers an empty 403 to another site", async (endpoint) => {
    await expectEmpty(await call(endpoint, { origin: "https://evil.example" }), 403);
  });

  test.each(changing)("$name answers an empty 403 without an Origin header", async (endpoint) => {
    await expectEmpty(await call(endpoint, { origin: null }), 403);
  });
});

describe("every route except entry and the setup check is closed to someone who is not signed in", () => {
  test("entry and the setup check are the only public routes", () => {
    for (const name of PUBLIC) expect(all.map((endpoint) => endpoint.name)).toContain(name);
    expect(PUBLIC).toHaveLength(2);
  });

  test.each(guarded)("$name answers an empty 401 without a session", async (endpoint) => {
    await expectEmpty(await call(endpoint), 401);
  });

  test.each(guarded)("$name answers an empty 401 to a made-up session cookie", async (endpoint) => {
    browser.cookies = new CookieJar({ ural_session: "x".repeat(43) });

    await expectEmpty(await call(endpoint), 401);
  });
});

describe("every /api/admin route does not exist for someone who is not the admin (PLAN.md 10)", () => {
  test.each(adminOnly)("$name answers an empty 404 to a signed-in person", async (endpoint) => {
    browser.cookies = new CookieJar({ ural_session: await signIn(await addPerson()) });

    await expectEmpty(await call(endpoint), 404);
  });
});
