import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { POST as INTRO_SEEN } from "@/app/api/intro-seen/route";
import { DELETE as DELETE_MY_DATA } from "@/app/api/my-data/route";
import { PATCH as SETTINGS } from "@/app/api/settings/route";
import { chats, memories, messages } from "@/lib/db/schema";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase, testDb } from "./helpers/db";
import { addPerson, personRow, signIn } from "./helpers/people";
import { apiRequest, noParams } from "./helpers/requests";

/*
 * The routes behind Settings and the end of the intro (PLAN.md sections 7.3,
 * 8.7 and 10), called as functions with a real database.
 */

const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

async function signedInAs(person: { id: string }): Promise<void> {
  browser.cookies = new CookieJar({ ural_session: await signIn(person) });
}

const introSeen = (origin?: string | null) =>
  INTRO_SEEN(apiRequest("/api/intro-seen", { method: "POST", origin }), noParams());
const changeSettings = (json: unknown) =>
  SETTINGS(apiRequest("/api/settings", { method: "PATCH", json }), noParams());
const deleteMyData = (origin?: string | null) =>
  DELETE_MY_DATA(apiRequest("/api/my-data", { method: "DELETE", origin }), noParams());

/** A chat with two messages and one memory for a person. */
async function giveData(personId: string, options: { deleted?: boolean } = {}): Promise<void> {
  const [chat] = await testDb()
    .insert(chats)
    .values({ personId, title: "a chat", deletedAt: options.deleted ? new Date() : null })
    .returning({ id: chats.id });
  await testDb()
    .insert(messages)
    .values([
      { chatId: chat.id, role: "user", content: "a question" },
      { chatId: chat.id, role: "assistant", content: "an answer", model: "some/model:free" },
    ]);
  await testDb().insert(memories).values({ personId, text: "a fact" });
}

async function count(personId: string) {
  const db = testDb();
  const own = await db.select({ id: chats.id }).from(chats).where(eq(chats.personId, personId));
  const all = await db.select({ chatId: messages.chatId }).from(messages);
  const facts = await db.select({ id: memories.id }).from(memories).where(eq(memories.personId, personId));
  const ids = new Set(own.map((chat) => chat.id));
  return {
    chats: own.length,
    messages: all.filter((message) => ids.has(message.chatId)).length,
    memories: facts.length,
  };
}

beforeEach(async () => {
  await emptyDatabase();
  browser.cookies = new CookieJar();
});

describe("POST /api/intro-seen", () => {
  test("someone who is not signed in gets 401 and nothing else", async () => {
    const response = await introSeen();
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
  });

  test("marks the intro as seen for the person who asks, and only for them", async () => {
    const person = await addPerson();
    const other = await addPerson();
    await signedInAs(person);

    expect((await introSeen()).status).toBe(204);

    expect((await personRow(person.id))?.introSeenAt).toBeInstanceOf(Date);
    expect((await personRow(other.id))?.introSeenAt).toBeNull();
  });

  test("keeps the first time when asked again", async () => {
    const first = new Date("2026-01-01T00:00:00Z");
    const person = await addPerson({ introSeenAt: first });
    await signedInAs(person);

    expect((await introSeen()).status).toBe(204);

    expect((await personRow(person.id))?.introSeenAt?.toISOString()).toBe(first.toISOString());
  });

  test("a request from another site is refused", async () => {
    const person = await addPerson();
    await signedInAs(person);

    expect((await introSeen("https://evil.example")).status).toBe(403);
    expect((await personRow(person.id))?.introSeenAt).toBeNull();
  });
});

describe("PATCH /api/settings", () => {
  test("someone who is not signed in gets 401", async () => {
    expect((await changeSettings({ soundOn: false })).status).toBe(401);
  });

  test("turns the sound on and off for the person who asks, and only for them", async () => {
    const person = await addPerson();
    const other = await addPerson();
    await signedInAs(person);

    expect((await changeSettings({ soundOn: true })).status).toBe(204);
    expect((await personRow(person.id))?.soundOn).toBe(true);
    expect((await personRow(other.id))?.soundOn).toBe(false);

    expect((await changeSettings({ soundOn: false })).status).toBe(204);
    expect((await personRow(person.id))?.soundOn).toBe(false);
  });

  test.each([[{}], [{ soundOn: "yes" }], [{ soundOn: 1 }], [null]])(
    "a body of %j is refused and changes nothing",
    async (body) => {
      const person = await addPerson();
      await signedInAs(person);

      expect((await changeSettings(body)).status).toBe(400);
      expect((await personRow(person.id))?.soundOn).toBe(false);
    },
  );
});

describe("DELETE /api/my-data", () => {
  test("someone who is not signed in gets 401", async () => {
    expect((await deleteMyData()).status).toBe(401);
  });

  test("removes every chat, message and memory of the person, also chats they had deleted before", async () => {
    const person = await addPerson();
    await giveData(person.id);
    await giveData(person.id, { deleted: true });
    await signedInAs(person);
    expect(await count(person.id)).toEqual({ chats: 2, messages: 4, memories: 2 });

    expect((await deleteMyData()).status).toBe(204);

    expect(await count(person.id)).toEqual({ chats: 0, messages: 0, memories: 0 });
  });

  test("leaves other people's chats and memory alone", async () => {
    const person = await addPerson();
    const other = await addPerson();
    await giveData(person.id);
    await giveData(other.id);
    await signedInAs(person);

    await deleteMyData();

    expect(await count(other.id)).toEqual({ chats: 1, messages: 2, memories: 1 });
  });

  test("the person and their key stay, and they stay signed in", async () => {
    const person = await addPerson();
    await giveData(person.id);
    await signedInAs(person);

    await deleteMyData();

    expect(await personRow(person.id)).toMatchObject({ id: person.id, active: true });
    expect((await changeSettings({ soundOn: false })).status).toBe(204);
  });

  test("can be asked twice", async () => {
    const person = await addPerson();
    await giveData(person.id);
    await signedInAs(person);

    expect((await deleteMyData()).status).toBe(204);
    expect((await deleteMyData()).status).toBe(204);
  });

  test("a request from another site is refused and deletes nothing", async () => {
    const person = await addPerson();
    await giveData(person.id);
    await signedInAs(person);

    expect((await deleteMyData("https://evil.example")).status).toBe(403);
    expect(await count(person.id)).toEqual({ chats: 1, messages: 2, memories: 1 });
  });
});
