import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { PATCH } from "@/app/api/admin/people/[id]/route";
import { GET, POST } from "@/app/api/admin/people/route";
import { POST as ENTER } from "@/app/api/enter/route";
import { hashKey } from "@/lib/auth/keys";
import { findPersonByToken } from "@/lib/auth/session";
import { people } from "@/lib/db/schema";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase, testDb } from "./helpers/db";
import { addAdmin, addPerson, isStoredAnywhere, personRow, signIn, type TestPerson } from "./helpers/people";
import { apiRequest, noParams, routeParams } from "./helpers/requests";

/*
 * /api/admin/people (PLAN.md 8.9 and 10), called as functions with a real
 * database. Admin routes answer 401 to someone who is not signed in and 404
 * to someone who is signed in but is not the admin.
 */

const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const GENERATED_SHAPE = /^[a-z2-7]{4}(-[a-z2-7]{4}){6}$/;

/** From here on, requests carry this person's session cookie. */
async function signedInAs(person: { id: string }): Promise<string> {
  const token = await signIn(person);
  browser.cookies = new CookieJar({ ural_session: token });
  return token;
}

function signedOut(): void {
  browser.cookies = new CookieJar();
}

type Send = { origin?: string | null; rawBody?: string };

const listPeople = () => GET(apiRequest("/api/admin/people"), noParams());

function createPerson(body: unknown, options: Send = {}): Promise<Response> {
  const payload = options.rawBody === undefined ? { json: body } : { rawBody: options.rawBody };
  return POST(
    apiRequest("/api/admin/people", { method: "POST", origin: options.origin, ...payload }),
    noParams(),
  );
}

function changePerson(id: string, body: unknown, options: Send = {}): Promise<Response> {
  const payload = options.rawBody === undefined ? { json: body } : { rawBody: options.rawBody };
  return PATCH(
    apiRequest(`/api/admin/people/${id}`, { method: "PATCH", origin: options.origin, ...payload }),
    routeParams({ id }),
  );
}

async function expectEmpty(response: Response, status: number): Promise<void> {
  expect(response.status).toBe(status);
  expect(await response.text()).toBe("");
}

const everyone = () => testDb().select().from(people);

let admin: TestPerson;

beforeEach(async () => {
  await emptyDatabase();
  admin = await addAdmin({ name: "the admin", createdAt: new Date("2026-11-01T00:00:00Z") });
  signedOut();
});

describe("GET /api/admin/people", () => {
  test("gives the admin everyone, oldest first", async () => {
    await addPerson({ name: "Grace", createdAt: new Date("2026-11-03T00:00:00Z") });
    await addPerson({ name: "Ada", createdAt: new Date("2026-11-02T00:00:00Z"), active: false });
    await signedInAs(admin);

    const response = await listPeople();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.people).toMatchObject([
      { id: admin.id, name: "the admin", isAdmin: true, active: true, createdAt: "2026-11-01T00:00:00.000Z" },
      { name: "Ada", isAdmin: false, active: false, createdAt: "2026-11-02T00:00:00.000Z", lastSeenAt: null },
      { name: "Grace", isAdmin: false, active: true, createdAt: "2026-11-03T00:00:00.000Z", lastSeenAt: null },
    ]);
    expect(Object.keys(body)).toEqual(["people"]);
  });

  test("contains no key hash", async () => {
    await addPerson();
    await signedInAs(admin);

    const text = await (await listPeople()).text();

    for (const row of await everyone()) expect(text).not.toContain(row.keyHash);
  });

  test("answers an empty 401 to someone who is not signed in", async () => {
    await expectEmpty(await listPeople(), 401);
  });

  test("answers an empty 404 to someone who is signed in but is not the admin", async () => {
    await signedInAs(await addPerson());

    await expectEmpty(await listPeople(), 404);
  });
});

describe("POST /api/admin/people { name }: create a key", () => {
  test("answers 201 with the new person and their key", async () => {
    await signedInAs(admin);

    const response = await createPerson({ name: "Ada" });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.key).toMatch(GENERATED_SHAPE);
    expect(body.person).toMatchObject({ name: "Ada", isAdmin: false, active: true, lastSeenAt: null });
    expect(Object.keys(body).sort()).toEqual(["key", "person"]);
  });

  test("stores only the hash of the key", async () => {
    await signedInAs(admin);

    const { key, person } = await (await createPerson({ name: "Ada" })).json();

    expect((await personRow(person.id)).keyHash).toBe(hashKey(key));
    expect(await isStoredAnywhere(key)).toBe(false);
  });

  test("shows the key once: it is not in the list afterwards", async () => {
    await signedInAs(admin);
    const { key } = await (await createPerson({ name: "Ada" })).json();

    const list = await (await listPeople()).text();

    expect(list).toContain("Ada");
    expect(list).not.toContain(key);
  });

  test("trims the name", async () => {
    await signedInAs(admin);

    const { person } = await (await createPerson({ name: "  Ada Lovelace  " })).json();

    expect(person.name).toBe("Ada Lovelace");
    expect((await personRow(person.id)).name).toBe("Ada Lovelace");
  });

  test("accepts a name of 60 characters", async () => {
    await signedInAs(admin);

    expect((await createPerson({ name: "n".repeat(60) })).status).toBe(201);
  });

  test.each([
    ["no name", {}],
    ["an empty name", { name: "" }],
    ["a name of only spaces", { name: "   " }],
    ["a name of 61 characters", { name: "n".repeat(61) }],
    ["a name that is not text", { name: 42 }],
    ["a name with a line break in it", { name: "Ada\nLovelace" }],
    ["a name with a tab in it", { name: "Ada\tLovelace" }],
    ["a name with a control character in it", { name: "Ada\u0000" }],
    ["a name with an escape character in it", { name: "\u001b[31mAda" }],
    ["a name of only zero-width characters", { name: "\u200b\u200d\u2060" }],
    ["a name of only a combining accent", { name: "\u0301" }],
  ])("%s gets an empty 400 and creates no one", async (_what, body) => {
    await signedInAs(admin);

    await expectEmpty(await createPerson(body), 400);
    expect(await everyone()).toHaveLength(1);
  });

  test.each(["Zoë", "李雷", "Мария", "O'Brien-Smith", "R2-D2", "42", "🦊", "Ada 🦊 Lovelace", "?"])(
    'accepts the name "%s"',
    async (name) => {
      await signedInAs(admin);

      const response = await createPerson({ name });

      expect(response.status).toBe(201);
      expect((await response.json()).person.name).toBe(name);
    },
  );

  test("a line break around the name is trimmed away like any other space", async () => {
    await signedInAs(admin);

    const { person } = await (await createPerson({ name: "\n Ada \t" })).json();

    expect(person.name).toBe("Ada");
  });

  test("a body that is not JSON gets an empty 400", async () => {
    await signedInAs(admin);

    await expectEmpty(await createPerson(undefined, { rawBody: "name=Ada" }), 400);
    expect(await everyone()).toHaveLength(1);
  });

  test("cannot create an admin: extra fields are ignored", async () => {
    await signedInAs(admin);

    const { person } = await (await createPerson({ name: "Ada", isAdmin: true, active: false })).json();

    expect(await personRow(person.id)).toMatchObject({ isAdmin: false, active: true });
  });

  test("answers an empty 401 to someone who is not signed in, and creates no one", async () => {
    await expectEmpty(await createPerson({ name: "Ada" }), 401);
    expect(await everyone()).toHaveLength(1);
  });

  test("answers an empty 404 to a non-admin, and creates no one", async () => {
    await signedInAs(await addPerson());

    await expectEmpty(await createPerson({ name: "Ada" }), 404);
    expect(await everyone()).toHaveLength(2);
  });

  test("answers an empty 403 to another site, even with the admin's cookie", async () => {
    await signedInAs(admin);

    await expectEmpty(await createPerson({ name: "Ada" }, { origin: "https://evil.example" }), 403);
    expect(await everyone()).toHaveLength(1);
  });
});

describe("PATCH /api/admin/people/[id]: rename", () => {
  test("renames the person and answers with them", async () => {
    const ada = await addPerson({ name: "Ada" });
    await signedInAs(admin);

    const response = await changePerson(ada.id, { name: "  Ada Lovelace " });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      person: { id: ada.id, name: "Ada Lovelace", active: true, isAdmin: false },
    });
    expect((await personRow(ada.id)).name).toBe("Ada Lovelace");
  });

  test("leaves the renamed person signed in", async () => {
    const ada = await addPerson({ name: "Ada" });
    const adaToken = await signIn(ada);
    await signedInAs(admin);

    await changePerson(ada.id, { name: "Ada Lovelace" });

    expect(await findPersonByToken(adaToken)).toMatchObject({ name: "Ada Lovelace" });
  });
});

describe("PATCH /api/admin/people/[id]: turn off and on", () => {
  test("turning a person off logs them out everywhere", async () => {
    const ada = await addPerson();
    const phone = await signIn(ada);
    const laptop = await signIn(ada);
    await signedInAs(admin);

    const response = await changePerson(ada.id, { active: false });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ person: { id: ada.id, active: false } });
    expect(await findPersonByToken(phone)).toBeNull();
    expect(await findPersonByToken(laptop)).toBeNull();
  });

  test("a person who is turned off is no longer signed in to the API", async () => {
    const ada = await addPerson();
    const adaToken = await signIn(ada);
    // Signed in, but not the admin: the admin routes do not exist for Ada.
    browser.cookies = new CookieJar({ ural_session: adaToken });
    await expectEmpty(await listPeople(), 404);

    await signedInAs(admin);
    await changePerson(ada.id, { active: false });

    // Now Ada is not signed in at all.
    browser.cookies = new CookieJar({ ural_session: adaToken });
    await expectEmpty(await listPeople(), 401);
  });

  test("turning a person on again does not bring their old sessions back", async () => {
    const ada = await addPerson();
    const oldToken = await signIn(ada);
    await signedInAs(admin);
    await changePerson(ada.id, { active: false });

    const response = await changePerson(ada.id, { active: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ person: { id: ada.id, active: true } });
    expect(await findPersonByToken(oldToken)).toBeNull();
  });

  test("the admin cannot be turned off: an empty 409, and they stay signed in", async () => {
    const adminToken = await signedInAs(admin);

    await expectEmpty(await changePerson(admin.id, { active: false }), 409);

    expect((await personRow(admin.id)).active).toBe(true);
    expect(await findPersonByToken(adminToken)).toMatchObject({ id: admin.id });
  });
});

describe("PATCH /api/admin/people/[id]: what it refuses", () => {
  test("an id nobody has gets an empty 404", async () => {
    await signedInAs(admin);

    await expectEmpty(await changePerson(randomUUID(), { name: "nobody" }), 404);
  });

  test.each(["42", "not-a-uuid", "'; drop table people; --", ""])(
    'an id that is not a UUID ("%s") gets an empty 404, not an error',
    async (id) => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      await signedInAs(admin);

      await expectEmpty(await changePerson(id, { name: "nobody" }), 404);
      expect(error).not.toHaveBeenCalled();
      expect(await everyone()).toHaveLength(1);
    },
  );

  test.each([
    ["an empty change", {}],
    ["an empty name", { name: "" }],
    ["a name of only spaces", { name: "   " }],
    ["a name of 61 characters", { name: "n".repeat(61) }],
    ["a name that is not text", { name: 42 }],
    ["a name with a line break in it", { name: "Ada\nLovelace" }],
    ["a name with a tab in it", { name: "Ada\tLovelace" }],
    ["a name with a control character in it", { name: "Ada\u0000" }],
    ["a name with an escape character in it", { name: "\u001b[31mAda" }],
    ["a name of only zero-width characters", { name: "\u200b\u200d\u2060" }],
    ["a name of only a combining accent", { name: "\u0301" }],
    ["a bad name sent along with a good on/off value", { name: "\u200b", active: false }],
    ["an on/off value that is not a boolean", { active: "off" }],
    ["only fields that cannot be changed", { isAdmin: true }],
  ])("%s gets an empty 400 and changes nothing", async (_what, body) => {
    const ada = await addPerson({ name: "Ada" });
    const before = await personRow(ada.id);
    await signedInAs(admin);

    await expectEmpty(await changePerson(ada.id, body), 400);
    expect(await personRow(ada.id)).toEqual(before);
  });

  test("nobody can be made an admin or given another key: other fields are ignored", async () => {
    const ada = await addPerson({ name: "Ada" });
    const before = await personRow(ada.id);
    await signedInAs(admin);

    const response = await changePerson(ada.id, {
      name: "Ada L.",
      isAdmin: true,
      keyHash: hashKey("a key of my choosing"),
      id: randomUUID(),
    });

    expect(response.status).toBe(200);
    expect(await personRow(ada.id)).toEqual({ ...before, name: "Ada L." });
  });

  test("answers an empty 401 to someone who is not signed in, and changes nothing", async () => {
    const ada = await addPerson({ name: "Ada" });

    await expectEmpty(await changePerson(ada.id, { name: "renamed", active: false }), 401);
    expect(await personRow(ada.id)).toMatchObject({ name: "Ada", active: true });
  });

  test("answers an empty 404 to a non-admin, who can change no one, themself included", async () => {
    const ada = await addPerson({ name: "Ada" });
    const grace = await addPerson({ name: "Grace" });
    await signedInAs(ada);

    await expectEmpty(await changePerson(grace.id, { active: false }), 404);
    await expectEmpty(await changePerson(ada.id, { name: "Ada the admin" }), 404);
    await expectEmpty(await changePerson(admin.id, { name: "demoted" }), 404);

    expect(await personRow(grace.id)).toMatchObject({ name: "Grace", active: true });
    expect(await personRow(ada.id)).toMatchObject({ name: "Ada" });
    expect(await personRow(admin.id)).toMatchObject({ name: "the admin" });
  });

  test("answers an empty 403 to another site, even with the admin's cookie", async () => {
    const ada = await addPerson({ name: "Ada" });
    await signedInAs(admin);

    await expectEmpty(
      await changePerson(ada.id, { active: false }, { origin: "https://evil.example" }),
      403,
    );
    expect((await personRow(ada.id)).active).toBe(true);
  });
});

describe("the life of a key (PLAN.md 14, M1: create, enter, turn off, turn on)", () => {
  /** Types a key into the entry screen of a browser without cookies; returns the response and the session cookie. */
  async function enter(key: string): Promise<{ status: number; token: string | undefined }> {
    browser.cookies = new CookieJar();
    const response = await ENTER(
      apiRequest("/api/enter", { method: "POST", ip: "203.0.113.7", json: { key } }),
      noParams(),
    );
    return { status: response.status, token: browser.cookies.writtenCookie("ural_session")?.value };
  }

  test("a friend enters with a new key, is logged out when turned off, and must enter again when turned on", async () => {
    // The admin creates a key for a friend.
    await signedInAs(admin);
    const { key, person } = await (await createPerson({ name: "a friend" })).json();

    // The friend enters with it.
    const first = await enter(key);
    expect(first.status).toBe(200);
    expect(await findPersonByToken(first.token!)).toMatchObject({ id: person.id, name: "a friend" });

    // The admin turns the friend off: logged out, and the key no longer opens the door.
    await signedInAs(admin);
    expect((await changePerson(person.id, { active: false })).status).toBe(200);
    expect(await findPersonByToken(first.token!)).toBeNull();
    expect((await enter(key)).status).toBe(401);

    // Turned on again: the old session stays dead, the key works again.
    await signedInAs(admin);
    expect((await changePerson(person.id, { active: true })).status).toBe(200);
    expect(await findPersonByToken(first.token!)).toBeNull();
    const second = await enter(key);
    expect(second.status).toBe(200);
    expect(second.token).not.toBe(first.token);
    expect(await findPersonByToken(second.token!)).toMatchObject({ id: person.id });
  });
});
