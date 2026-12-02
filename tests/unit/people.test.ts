import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import { changePerson, createPerson, listPeople } from "@/lib/admin/people";
import { hashKey } from "@/lib/auth/keys";
import { createSession, findPersonByToken } from "@/lib/auth/session";
import { people } from "@/lib/db/schema";
import { emptyDatabase, testDb } from "./helpers/db";
import { addAdmin, addPerson, isStoredAnywhere, personRow, sessionRows } from "./helpers/people";

/*
 * PLAN.md 8.9, what the admin can do: list people, create a key (shown once,
 * stored only as a hash), rename, turn off (which revokes sessions), turn on.
 */

const GENERATED_SHAPE = /^[a-z2-7]{4}(-[a-z2-7]{4}){6}$/;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

beforeEach(emptyDatabase);

describe("listPeople", () => {
  test("lists everyone, oldest first", async () => {
    await addPerson({ name: "second", createdAt: daysAgo(2) });
    await addPerson({ name: "newest", createdAt: daysAgo(1) });
    await addAdmin({ name: "first", createdAt: daysAgo(3) });

    expect((await listPeople()).map((person) => person.name)).toEqual(["first", "second", "newest"]);
  });

  test("shows name, created, last active, on or off, and who is the admin", async () => {
    const createdAt = new Date("2026-11-01T08:30:00.000Z");
    const ada = await addPerson({ name: "Ada", createdAt, active: false });

    expect(await listPeople()).toEqual([
      {
        id: ada.id,
        name: "Ada",
        isAdmin: false,
        active: false,
        createdAt: "2026-11-01T08:30:00.000Z",
        lastSeenAt: null,
      },
    ]);
  });

  test("last active is a time once the person has entered", async () => {
    const ada = await addPerson();
    await createSession(ada.id);

    const [listed] = await listPeople();

    expect(listed.lastSeenAt).toBe((await personRow(ada.id)).lastSeenAt!.toISOString());
  });

  test("never includes a key hash", async () => {
    const ada = await addPerson();

    const listed = await listPeople();

    expect(JSON.stringify(listed)).not.toContain((await personRow(ada.id)).keyHash);
    expect(Object.keys(listed[0])).not.toContain("keyHash");
  });

  test("is empty when there is no one", async () => {
    expect(await listPeople()).toEqual([]);
  });
});

describe("createPerson", () => {
  test("returns a freshly generated key", async () => {
    const { key } = await createPerson("Ada");

    expect(key).toMatch(GENERATED_SHAPE);
  });

  test("the returned key hashes to the stored hash", async () => {
    const { person, key } = await createPerson("Ada");

    expect((await personRow(person.id)).keyHash).toBe(hashKey(key));
  });

  test("the key is never stored in readable form", async () => {
    const { key } = await createPerson("Ada");

    expect(await isStoredAnywhere(key)).toBe(false);
    expect(await isStoredAnywhere(key.replace(/-/g, ""))).toBe(false);
  });

  test("the new person is on, is not an admin and has not entered or seen the intro yet", async () => {
    const { person } = await createPerson("Ada");

    expect(person).toMatchObject({ name: "Ada", isAdmin: false, active: true, lastSeenAt: null });
    expect(await personRow(person.id)).toMatchObject({
      name: "Ada",
      isAdmin: false,
      active: true,
      introSeenAt: null,
      soundOn: false,
      lastSeenAt: null,
    });
    expect(await listPeople()).toEqual([person]);
  });

  test("two people may have the same name, and get different keys", async () => {
    const first = await createPerson("Ada");
    const second = await createPerson("Ada");

    expect(first.key).not.toBe(second.key);
    expect(first.person.id).not.toBe(second.person.id);
    expect(await testDb().select().from(people)).toHaveLength(2);
  });
});

describe("changePerson: rename", () => {
  test("changes the name and nothing else", async () => {
    const ada = await addPerson({ name: "Ada" });
    const before = await personRow(ada.id);

    const result = await changePerson(ada.id, { name: "Ada Lovelace" });

    expect(result).toMatchObject({ ok: true, person: { id: ada.id, name: "Ada Lovelace", active: true } });
    expect(await personRow(ada.id)).toEqual({ ...before, name: "Ada Lovelace" });
  });

  test("does not log the person out", async () => {
    const ada = await addPerson({ name: "Ada" });
    const token = await createSession(ada.id);

    await changePerson(ada.id, { name: "Ada Lovelace" });

    expect(await findPersonByToken(token)).toMatchObject({ id: ada.id, name: "Ada Lovelace" });
  });

  test("an admin can be renamed", async () => {
    const admin = await addAdmin();

    const result = await changePerson(admin.id, { name: "the owner" });

    expect(result).toMatchObject({ ok: true, person: { name: "the owner", isAdmin: true } });
  });
});

describe("changePerson: turn off", () => {
  test("turns the person off and revokes every session they have", async () => {
    const ada = await addPerson();
    const phone = await createSession(ada.id);
    const laptop = await createSession(ada.id);

    const result = await changePerson(ada.id, { active: false });

    expect(result).toMatchObject({ ok: true, person: { id: ada.id, active: false } });
    expect((await personRow(ada.id)).active).toBe(false);
    expect(await findPersonByToken(phone)).toBeNull();
    expect(await findPersonByToken(laptop)).toBeNull();
    expect((await sessionRows(ada.id)).every((row) => row.revokedAt !== null)).toBe(true);
  });

  test("leaves everyone else signed in", async () => {
    const ada = await addPerson();
    const grace = await addPerson();
    const graceToken = await createSession(grace.id);

    await changePerson(ada.id, { active: false });

    expect(await findPersonByToken(graceToken)).toMatchObject({ id: grace.id });
    expect((await personRow(grace.id)).active).toBe(true);
  });

  test("can be combined with a rename", async () => {
    const ada = await addPerson({ name: "Ada" });
    const token = await createSession(ada.id);

    const result = await changePerson(ada.id, { name: "Ada (left)", active: false });

    expect(result).toMatchObject({ ok: true, person: { name: "Ada (left)", active: false } });
    expect(await findPersonByToken(token)).toBeNull();
  });

  test("turning off someone who is already off is fine", async () => {
    const ada = await addPerson({ active: false });

    expect(await changePerson(ada.id, { active: false })).toMatchObject({
      ok: true,
      person: { active: false },
    });
  });
});

describe("changePerson: turn on", () => {
  test("turns the person on again", async () => {
    const ada = await addPerson({ active: false });

    const result = await changePerson(ada.id, { active: true });

    expect(result).toMatchObject({ ok: true, person: { id: ada.id, active: true } });
    expect((await personRow(ada.id)).active).toBe(true);
  });

  test("does not revive the sessions that turning off revoked", async () => {
    const ada = await addPerson();
    const oldToken = await createSession(ada.id);

    await changePerson(ada.id, { active: false });
    await changePerson(ada.id, { active: true });

    expect(await findPersonByToken(oldToken)).toBeNull();
    // They enter with their key again and get a new session.
    expect(await findPersonByToken(await createSession(ada.id))).toMatchObject({ id: ada.id });
  });

  // The race: an entry in flight during "turn off" creates its session after the revoke.
  test("does not activate a session that slipped in while the person was off", async () => {
    const ada = await addPerson();
    await changePerson(ada.id, { active: false });
    // POST /api/enter read the person as active just before the admin's click,
    // and creates the session just after it.
    const lateToken = await createSession(ada.id);
    expect(await findPersonByToken(lateToken)).toBeNull();

    await changePerson(ada.id, { active: true });

    expect(await findPersonByToken(lateToken)).toBeNull();
  });

  test("ends such a session for good: it is revoked, not merely waiting", async () => {
    const ada = await addPerson({ active: false });
    await createSession(ada.id);

    await changePerson(ada.id, { active: true });

    const rows = await sessionRows(ada.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].revokedAt).not.toBeNull();
  });

  test("a rename sent along with turning on changes both, and still revives nothing", async () => {
    const ada = await addPerson({ name: "Ada", active: false });
    const lateToken = await createSession(ada.id);

    const result = await changePerson(ada.id, { name: "Ada (back)", active: true });

    expect(result).toMatchObject({ ok: true, person: { name: "Ada (back)", active: true } });
    expect(await findPersonByToken(lateToken)).toBeNull();
  });

  test("renaming someone who is off leaves them off and their sessions as they were", async () => {
    const ada = await addPerson({ name: "Ada", active: false });
    await createSession(ada.id);

    await changePerson(ada.id, { name: "Ada (left)" });

    expect((await personRow(ada.id)).active).toBe(false);
    expect((await sessionRows(ada.id))[0].revokedAt).toBeNull();
  });

  test("turning on someone who is already on does not log them out", async () => {
    const ada = await addPerson();
    const token = await createSession(ada.id);

    await changePerson(ada.id, { active: true });

    expect(await findPersonByToken(token)).toMatchObject({ id: ada.id });
  });
});

describe("changePerson: an admin cannot be turned off", () => {
  test("the change is refused and the admin stays on and signed in", async () => {
    const admin = await addAdmin();
    const token = await createSession(admin.id);

    const result = await changePerson(admin.id, { active: false });

    expect(result).toEqual({ ok: false, reason: "is-admin" });
    expect((await personRow(admin.id)).active).toBe(true);
    expect(await findPersonByToken(token)).toMatchObject({ id: admin.id, isAdmin: true });
  });

  test("a rename sent along with it is refused too", async () => {
    const admin = await addAdmin({ name: "the admin" });

    const result = await changePerson(admin.id, { name: "gone", active: false });

    expect(result).toEqual({ ok: false, reason: "is-admin" });
    expect((await personRow(admin.id)).name).toBe("the admin");
  });
});

describe("changePerson: edge cases", () => {
  test("an unknown id is reported as not found, and no one changes", async () => {
    const ada = await addPerson({ name: "Ada" });
    const before = await personRow(ada.id);

    const result = await changePerson(randomUUID(), { name: "nobody", active: false });

    expect(result).toEqual({ ok: false, reason: "not-found" });
    expect(await personRow(ada.id)).toEqual(before);
  });

  test("an empty change returns the person as they are", async () => {
    const ada = await addPerson({ name: "Ada" });
    const token = await createSession(ada.id);

    const result = await changePerson(ada.id, {});

    expect(result).toMatchObject({ ok: true, person: { id: ada.id, name: "Ada", active: true } });
    expect(await findPersonByToken(token)).toMatchObject({ id: ada.id });
  });
});
