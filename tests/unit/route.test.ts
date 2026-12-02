import { beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { empty, json, route } from "@/lib/api/route";
import { revokeSessions } from "@/lib/auth/session";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase } from "./helpers/db";
import { addAdmin, addPerson, signIn } from "./helpers/people";
import { apiRequest, noParams, routeParams } from "./helpers/requests";

/*
 * lib/api/route.ts: every API route is built with route(), so the same
 * checks run in the same order: Origin (403), access (401, or 404 for a
 * non-admin), body (400). Every refusal has an empty body.
 */

// cookies() and connection() only work while Next.js handles a request.
const next = vi.hoisted(() => ({
  jar: undefined as CookieJar | undefined,
  cookies: vi.fn(),
  connection: vi.fn(async () => {}),
}));
vi.mock("next/headers", () => ({ cookies: next.cookies }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: next.connection,
}));

const Thing = z.object({ name: z.string().trim().min(1).max(20) });

/** A handler that answers 200 "handled" and remembers what it was given. */
function recordingHandler() {
  return vi.fn((context: unknown) => {
    void context;
    return new Response("handled");
  });
}

async function expectEmpty(response: Response, status: number): Promise<void> {
  expect(response.status).toBe(status);
  expect(await response.text()).toBe("");
}

async function signedInAs(person: { id: string }): Promise<string> {
  const token = await signIn(person);
  next.jar = new CookieJar({ ural_session: token });
  return token;
}

beforeEach(async () => {
  await emptyDatabase();
  next.jar = new CookieJar();
  next.cookies.mockImplementation(async () => next.jar);
});

describe("1. Origin: a request that is not a GET must come from our own pages", () => {
  test.each(["POST", "PATCH", "PUT", "DELETE"] as const)(
    "%s from another site gets an empty 403",
    async (method) => {
      const handler = recordingHandler();
      const handle = route({ access: "public" }, handler);

      const response = await handle(
        apiRequest("/api/things", { method, origin: "https://evil.example" }),
        noParams(),
      );

      await expectEmpty(response, 403);
      expect(handler).not.toHaveBeenCalled();
    },
  );

  test("a POST without an Origin header gets an empty 403", async () => {
    const handler = recordingHandler();
    const handle = route({ access: "public" }, handler);

    const response = await handle(apiRequest("/api/things", { method: "POST", origin: null }), noParams());

    await expectEmpty(response, 403);
    expect(handler).not.toHaveBeenCalled();
  });

  test("a GET needs no Origin header", async () => {
    const handle = route({ access: "public" }, recordingHandler());

    const response = await handle(apiRequest("/api/things"), noParams());

    expect(response.status).toBe(200);
  });

  test("it comes first: the session is not even looked at, and the body is not read", async () => {
    const admin = await addAdmin();
    await signedInAs(admin);
    const handler = recordingHandler();
    const handle = route({ access: "admin", body: Thing }, handler);

    const response = await handle(
      apiRequest("/api/things", { method: "POST", origin: "https://evil.example", rawBody: "not json" }),
      noParams(),
    );

    await expectEmpty(response, 403);
    expect(next.cookies).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('2. Access "public"', () => {
  test("runs the handler without a session, with no person", async () => {
    const handler = recordingHandler();
    const handle = route({ access: "public" }, handler);

    const response = await handle(apiRequest("/api/things", { method: "POST" }), noParams());

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ person: null }));
    expect(next.cookies).not.toHaveBeenCalled();
  });
});

describe('2. Access "person": only for someone who is signed in', () => {
  test("without a session cookie: an empty 401", async () => {
    const handler = recordingHandler();
    const handle = route({ access: "person" }, handler);

    await expectEmpty(await handle(apiRequest("/api/things"), noParams()), 401);
    await expectEmpty(await handle(apiRequest("/api/things", { method: "POST" }), noParams()), 401);
    expect(handler).not.toHaveBeenCalled();
  });

  test("with a cookie that is not a session: an empty 401", async () => {
    next.jar = new CookieJar({ ural_session: "made-up" });
    const handle = route({ access: "person" }, recordingHandler());

    await expectEmpty(await handle(apiRequest("/api/things"), noParams()), 401);
  });

  test("with a revoked session: an empty 401", async () => {
    const ada = await addPerson();
    await signedInAs(ada);
    await revokeSessions(ada.id);
    const handle = route({ access: "person" }, recordingHandler());

    await expectEmpty(await handle(apiRequest("/api/things"), noParams()), 401);
  });

  test("with a live session: the handler runs and is given the person", async () => {
    const ada = await addPerson({ name: "Ada" });
    await signedInAs(ada);
    const handler = recordingHandler();
    const handle = route({ access: "person" }, handler);

    const response = await handle(apiRequest("/api/things"), noParams());

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ person: expect.objectContaining({ id: ada.id, name: "Ada" }) }),
    );
  });

  test("it comes before the body: a bad body without a session is a 401, not a 400", async () => {
    const handle = route({ access: "person", body: Thing }, recordingHandler());

    const response = await handle(
      apiRequest("/api/things", { method: "POST", rawBody: "not json" }),
      noParams(),
    );

    await expectEmpty(response, 401);
  });
});

describe('2. Access "admin": for anyone else the route does not exist', () => {
  test("without a session: an empty 401", async () => {
    const handler = recordingHandler();
    const handle = route({ access: "admin" }, handler);

    await expectEmpty(await handle(apiRequest("/api/admin/things"), noParams()), 401);
    expect(handler).not.toHaveBeenCalled();
  });

  test("signed in, but not an admin: an empty 404", async () => {
    await signedInAs(await addPerson());
    const handler = recordingHandler();
    const handle = route({ access: "admin" }, handler);

    await expectEmpty(await handle(apiRequest("/api/admin/things"), noParams()), 404);
    await expectEmpty(
      await handle(apiRequest("/api/admin/things", { method: "POST" }), noParams()),
      404,
    );
    expect(handler).not.toHaveBeenCalled();
  });

  test("it comes before the body: a non-admin gets a 404 whatever they send", async () => {
    await signedInAs(await addPerson());
    const handle = route({ access: "admin", body: Thing }, recordingHandler());

    const response = await handle(
      apiRequest("/api/admin/things", { method: "POST", rawBody: "not json" }),
      noParams(),
    );

    await expectEmpty(response, 404);
  });

  test("the admin: the handler runs and is given the person", async () => {
    const admin = await addAdmin();
    await signedInAs(admin);
    const handler = recordingHandler();
    const handle = route({ access: "admin" }, handler);

    const response = await handle(apiRequest("/api/admin/things"), noParams());

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ person: expect.objectContaining({ id: admin.id, isAdmin: true }) }),
    );
  });
});

describe("3. Body: JSON that fits the route's schema", () => {
  test.each([
    ["is not JSON", "{ name: "],
    ["is empty", ""],
    ["is JSON, but not an object", '"just a string"'],
    ["is null", "null"],
    ["lacks a required field", "{}"],
    ["has a field of the wrong type", '{"name": 5}'],
    ["has a field the schema refuses", '{"name": "   "}'],
    ["has a field that is too long", JSON.stringify({ name: "x".repeat(21) })],
  ])("a body that %s gets an empty 400", async (_what, rawBody) => {
    const handler = recordingHandler();
    const handle = route({ access: "public", body: Thing }, handler);

    const response = await handle(apiRequest("/api/things", { method: "POST", rawBody }), noParams());

    await expectEmpty(response, 400);
    expect(handler).not.toHaveBeenCalled();
  });

  test("a POST with no body at all gets an empty 400", async () => {
    const handle = route({ access: "public", body: Thing }, recordingHandler());

    await expectEmpty(await handle(apiRequest("/api/things", { method: "POST" }), noParams()), 400);
  });

  test("the handler gets the parsed body: cleaned up by the schema, unknown fields dropped", async () => {
    const handler = recordingHandler();
    const handle = route({ access: "public", body: Thing }, handler);

    await handle(
      apiRequest("/api/things", { method: "POST", json: { name: "  Ada  ", isAdmin: true } }),
      noParams(),
    );

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ body: { name: "Ada" } }));
  });

  test("a route without a schema gets no body", async () => {
    const handler = recordingHandler();
    const handle = route({ access: "public" }, handler);

    await handle(apiRequest("/api/things", { method: "POST", json: { name: "Ada" } }), noParams());

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ body: undefined }));
  });
});

describe("the happy path", () => {
  test("passes the request, the route's params, the parsed body and the person through", async () => {
    const ada = await addPerson({ name: "Ada" });
    await signedInAs(ada);
    const handler = recordingHandler();
    const handle = route<"person", typeof Thing, { id: string }>({ access: "person", body: Thing }, handler);
    const request = apiRequest("/api/things/42", { method: "PATCH", json: { name: "new name" } });

    await handle(request, routeParams({ id: "42" }));

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({
      request,
      params: { id: "42" },
      body: { name: "new name" },
      person: { id: ada.id, name: "Ada", isAdmin: false, introSeenAt: null, soundOn: false },
    });
  });

  test("returns the handler's response untouched", async () => {
    const answer = Response.json({ ok: true }, { status: 201, headers: { "x-test": "yes" } });
    const handle = route({ access: "public" }, async () => answer);

    const response = await handle(apiRequest("/api/things", { method: "POST" }), noParams());

    expect(response).toBe(answer);
  });

  test("waits for the request before doing anything, so a GET is never answered at build time", async () => {
    const order: string[] = [];
    next.connection.mockImplementationOnce(async () => {
      order.push("connection");
    });
    const handle = route({ access: "public" }, () => {
      order.push("handler");
      return new Response(null);
    });

    await handle(apiRequest("/api/things"), noParams());

    expect(order).toEqual(["connection", "handler"]);
  });
});

describe("when something goes wrong inside a route", () => {
  const KEY = "abcd-efgh-ijkl-mnop-qrst-uvwx-yz23";
  const MESSAGE = "a private message text";

  /** Everything that reached any console method, as one string. */
  function captureConsole(): () => string {
    const spies = (["error", "warn", "log", "info", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    return () => JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
  }

  test("a thrown error gets an empty 500", async () => {
    captureConsole();
    const handle = route({ access: "public" }, () => {
      throw new Error("boom");
    });

    await expectEmpty(await handle(apiRequest("/api/things", { method: "POST" }), noParams()), 500);
  });

  test("a rejected promise gets an empty 500 too", async () => {
    captureConsole();
    const handle = route({ access: "public" }, async () => {
      throw new Error("boom");
    });

    await expectEmpty(await handle(apiRequest("/api/things"), noParams()), 500);
  });

  test("the log line holds the method, the path and the error's name, and nothing else", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = route({ access: "public" }, () => {
      throw new TypeError("boom");
    });

    await handle(apiRequest("/api/things/42", { method: "POST" }), noParams());

    expect(error.mock.calls).toEqual([["[ural] POST /api/things/42 failed: TypeError"]]);
  });

  test("a database error's code is logged with it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = route({ access: "public" }, () => {
      throw Object.assign(new Error("duplicate key value"), { code: "23505" });
    });

    await handle(apiRequest("/api/things", { method: "POST" }), noParams());

    expect(error.mock.calls).toEqual([["[ural] POST /api/things failed: Error (23505)"]]);
  });

  test("something thrown that is not an Error is logged without its value", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = route({ access: "public" }, () => {
      throw `could not store ${MESSAGE}`;
    });

    await handle(apiRequest("/api/things", { method: "POST" }), noParams());

    expect(error.mock.calls).toEqual([["[ural] POST /api/things failed: UnknownError"]]);
  });

  test("nothing from the request reaches the log: no key, body, query, cookie or address", async () => {
    const ada = await addPerson();
    const token = await signedInAs(ada);
    const logged = captureConsole();
    const Body = z.object({ key: z.string(), text: z.string() });
    const handle = route({ access: "person", body: Body }, ({ body }) => {
      // The worst case: an error that quotes what it was given.
      throw Object.assign(new Error(`could not handle ${body.key}: ${body.text}`), {
        detail: body,
      });
    });

    const response = await handle(
      apiRequest("/api/things?q=private-search-words", {
        method: "POST",
        json: { key: KEY, text: MESSAGE },
        ip: "203.0.113.7",
      }),
      noParams(),
    );

    await expectEmpty(response, 500);
    const output = logged();
    expect(output).toContain("POST /api/things failed: Error");
    for (const secret of [KEY, MESSAGE, "private-search-words", token, "203.0.113.7", "could not handle"]) {
      expect(output).not.toContain(secret);
    }
  });

  test("a failure while checking the session is caught the same way", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    next.cookies.mockImplementation(async () => {
      throw new RangeError("no cookies today");
    });
    const handler = recordingHandler();
    const handle = route({ access: "person" }, handler);

    const response = await handle(apiRequest("/api/things"), noParams());

    await expectEmpty(response, 500);
    expect(handler).not.toHaveBeenCalled();
    expect(error.mock.calls).toEqual([["[ural] GET /api/things failed: RangeError"]]);
  });

  test("refusals (403, 401, 404, 400) and successes log nothing", async () => {
    const logged = captureConsole();
    await signedInAs(await addPerson());
    const open = route({ access: "public", body: Thing }, recordingHandler());
    const adminOnly = route({ access: "admin" }, recordingHandler());

    await open(apiRequest("/api/things", { method: "POST", origin: null }), noParams());
    await open(apiRequest("/api/things", { method: "POST", rawBody: "not json" }), noParams());
    await open(apiRequest("/api/things", { method: "POST", json: { name: "Ada" } }), noParams());
    await adminOnly(apiRequest("/api/admin/things"), noParams());
    next.jar = new CookieJar();
    await adminOnly(apiRequest("/api/admin/things"), noParams());

    expect(logged()).toBe("[]");
  });
});

describe("empty() and json(): the two kinds of answer a route gives", () => {
  test("empty() has a status and no body", async () => {
    const response = empty(401);

    expect(response.status).toBe(401);
    expect(response.body).toBeNull();
    expect(await response.text()).toBe("");
  });

  test("empty() can carry headers", () => {
    expect(empty(429, { "retry-after": "900" }).headers.get("retry-after")).toBe("900");
  });

  test("json() answers 200 with JSON that is never cached", async () => {
    const response = json({ people: [] });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ people: [] });
  });

  test("json() can set another status and more headers", () => {
    const response = json({ id: 1 }, { status: 201, headers: { "x-test": "yes" } });

    expect(response.status).toBe(201);
    expect(response.headers.get("x-test")).toBe("yes");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
