import { AdminApi, ownerApi } from "./support/admin";
import { addPerson, keyHash, people, personNamed, sessions } from "./support/db";
import { BASE_URL, OWNER_KEY, PORT } from "./support/env";
import { enter, expect, fromAddress, SAME_ORIGIN, signIn, test } from "./support/fixtures";

/*
 * The API seen from outside (PLAN.md sections 7.1, 8.9 and 10): who may call
 * what, and that requests must come from our own pages. No browser here.
 */

const SOME_ID = "00000000-0000-4000-8000-000000000000";
const FRIEND_KEY = "friend-key-for-tests";

/** Every admin call there is, each as a function of the client that makes it. */
const ADMIN_CALLS = [
  { name: "GET /api/admin/people", call: (api: AdminApi) => api.list() },
  { name: "POST /api/admin/people", call: (api: AdminApi) => api.create({ name: "intruder" }) },
  {
    name: "PATCH /api/admin/people/[id]",
    call: (api: AdminApi) => api.change(SOME_ID, { name: "intruder" }),
  },
];

test.describe("admin API, signed out", () => {
  for (const { name, call } of ADMIN_CALLS) {
    test(`${name} answers 401 with an empty body`, async ({ request }) => {
      const answer = await call(new AdminApi(request));

      expect(answer.status()).toBe(401);
      expect((await answer.body()).length).toBe(0);
      expect((await people()).map((person) => person.name)).toEqual(["owner"]);
    });
  }

  test("a made-up session cookie is no session", async ({ playwright }) => {
    const forger = await playwright.request.newContext({
      baseURL: BASE_URL,
      extraHTTPHeaders: { cookie: `ural_session=${"A".repeat(43)}` },
    });

    expect((await new AdminApi(forger).list()).status()).toBe(401);
    await forger.dispose();
  });
});

test.describe("admin API, signed in but not the admin", () => {
  for (const { name, call } of ADMIN_CALLS) {
    test(`${name} answers 404 with an empty body`, async ({ request }) => {
      await addPerson({ name: "friend", key: FRIEND_KEY });
      await signIn(request, FRIEND_KEY);

      const answer = await call(new AdminApi(request));

      expect(answer.status()).toBe(404);
      expect((await answer.body()).length).toBe(0);
      expect((await people()).map((person) => person.name)).toEqual(["owner", "friend"]);
    });
  }

  test("changing a person who does exist is 404 too, and changes nothing", async ({ request }) => {
    await addPerson({ name: "friend", key: FRIEND_KEY });
    await signIn(request, FRIEND_KEY);
    const owner = await personNamed("owner");
    const friend = await personNamed("friend");

    const renamed = await new AdminApi(request).change(owner.id, { name: "not the owner" });
    const promoted = await new AdminApi(request).change(friend.id, { isAdmin: true, name: "boss" });

    expect(renamed.status()).toBe(404);
    expect(promoted.status()).toBe(404);
    expect((await people()).map(({ name, is_admin }) => ({ name, is_admin }))).toEqual([
      { name: "owner", is_admin: true },
      { name: "friend", is_admin: false },
    ]);
  });
});

test.describe("admin API, as the owner", () => {
  test("lists people without anything that could open a door", async ({ request }) => {
    const api = await ownerApi(request);
    const { key } = await api.person("mira");

    const answer = await api.list();
    const listed = await answer.text();

    expect(answer.status()).toBe(200);
    expect(JSON.parse(listed).people.map((person: { name: string }) => person.name)).toEqual([
      "owner",
      "mira",
    ]);
    expect(listed.includes(key), "the list contains a key").toBe(false);
    expect(listed.includes(keyHash(key)), "the list contains a key hash").toBe(false);
    expect(listed.includes(keyHash(OWNER_KEY)), "the list contains a key hash").toBe(false);
  });

  test("turning off an admin is refused with 409", async ({ request }) => {
    const api = await ownerApi(request);
    const owner = await personNamed("owner");

    const answer = await api.change(owner.id, { active: false });

    expect(answer.status()).toBe(409);
    expect((await personNamed("owner")).active).toBe(true);
    // Still signed in: the refusal ended no session.
    expect((await api.list()).status()).toBe(200);
  });

  test("turning a person off ends their sessions; turning them on does not revive them", async ({
    request,
    playwright,
    ip,
  }) => {
    const api = await ownerApi(request);
    const { person, key } = await api.person("mira");
    const mira = await playwright.request.newContext({
      baseURL: BASE_URL,
      extraHTTPHeaders: fromAddress(ip),
    });
    await signIn(mira, key);

    expect((await api.change(person.id, { active: false })).status()).toBe(200);
    expect((await enter(mira, key)).status(), "her key while she is off").toBe(401);

    expect((await api.change(person.id, { active: true })).status()).toBe(200);
    const hers = (await sessions()).filter((session) => session.person_id === person.id);
    expect(hers).toHaveLength(1);
    expect(hers[0].revoked_at, "her old session").not.toBeNull();
    expect((await enter(mira, key)).status(), "her key once she is on again").toBe(200);
    await mira.dispose();
  });

  test("a person that does not exist is 404", async ({ request }) => {
    const api = await ownerApi(request);

    expect((await api.change(SOME_ID, { name: "nobody" })).status()).toBe(404);
    expect((await api.change("not-an-id", { name: "nobody" })).status()).toBe(404);
  });

  test("a body that makes no sense is 400 and changes nothing", async ({ request }) => {
    const api = await ownerApi(request);
    const owner = await personNamed("owner");

    const badNames = ["", "   ", "x".repeat(61), "two\nlines", "bell\u0007", "\u200b\u200b"];
    for (const body of [{}, { name: 7 }, ...badNames.map((name) => ({ name }))]) {
      expect((await api.create(body)).status(), `creating with ${JSON.stringify(body)}`).toBe(400);
    }
    for (const body of [{}, { active: "no" }, ...badNames.map((name) => ({ name }))]) {
      expect(
        (await api.change(owner.id, body)).status(),
        `changing with ${JSON.stringify(body)}`,
      ).toBe(400);
    }
    const notJson = await request.post("/api/admin/people", {
      data: "name=mira",
      headers: { ...SAME_ORIGIN, "content-type": "text/plain" },
    });
    expect(notJson.status()).toBe(400);

    expect((await people()).map((person) => person.name)).toEqual(["owner"]);
  });
});

test.describe("requests must come from our own pages (PLAN.md 7.1: check the Origin header)", () => {
  const ELSEWHERE: { from: string; headers: Record<string, string> }[] = [
    { from: "another site", headers: { origin: "https://evil.example" } },
    { from: "another port of this machine", headers: { origin: `http://localhost:${PORT + 1}` } },
    { from: "a sandboxed frame (Origin: null)", headers: { origin: "null" } },
    { from: "nowhere (no Origin header)", headers: {} },
  ];

  for (const { from, headers } of ELSEWHERE) {
    test(`POST /api/enter from ${from} is 403, even with the right key`, async ({ request }) => {
      const answer = await request.post("/api/enter", { data: { key: OWNER_KEY }, headers });

      expect(answer.status()).toBe(403);
      expect((await answer.body()).length).toBe(0);
      expect(answer.headers()["set-cookie"]).toBeUndefined();
      expect(await sessions()).toEqual([]);
    });

    test(`the owner's own session cannot be used from ${from}`, async ({ request }) => {
      await addPerson({ name: "mira", key: "mira-key-for-tests" });
      await signIn(request, OWNER_KEY);
      const mira = await personNamed("mira");

      const created = await request.post("/api/admin/people", { data: { name: "planted" }, headers });
      const changed = await request.patch(`/api/admin/people/${mira.id}`, {
        data: { active: false },
        headers,
      });

      expect(created.status()).toBe(403);
      expect(changed.status()).toBe(403);
      expect((await people()).map((person) => person.name)).toEqual(["owner", "mira"]);
      expect((await personNamed("mira")).active).toBe(true);
    });
  }

  test("reading needs no Origin: the owner's list is a plain GET", async ({ request }) => {
    await signIn(request, OWNER_KEY);

    expect((await request.get("/api/admin/people")).status()).toBe(200);
  });
});

test.describe("POST /api/enter with a body that is not { key }", () => {
  const ODD_BODIES = [
    { what: "no key", body: {} },
    { what: "an empty key", body: { key: "" } },
    { what: "a number as key", body: { key: 12345 } },
    { what: "a key of 201 characters", body: { key: "k".repeat(201) } },
    { what: "a list", body: [] },
  ];

  for (const { what, body } of ODD_BODIES) {
    test(`${what} is 400 and signs nobody in`, async ({ request }) => {
      const answer = await request.post("/api/enter", { data: body, headers: SAME_ORIGIN });

      expect(answer.status()).toBe(400);
      expect((await answer.body()).length).toBe(0);
      expect(await sessions()).toEqual([]);
    });
  }
});
