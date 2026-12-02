import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { getAdmin, getPerson } from "@/lib/auth/guards";
import { revokeSessions } from "@/lib/auth/session";
import { people } from "@/lib/db/schema";
import { CookieJar } from "./helpers/cookies";
import { emptyDatabase, testDb } from "./helpers/db";
import { addAdmin, addPerson, signIn } from "./helpers/people";

/*
 * lib/auth/guards.ts: what a page calls before it shows anything. For
 * someone who is not signed in there is no person, and the page renders
 * nothing (the layout shows the entry screen at that address); nobody is
 * redirected. For someone who is not the admin, an admin page does not exist.
 */

const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));

// In Next.js, redirect() and notFound() end the render by throwing. So do these.
class Redirected extends Error {
  constructor(readonly to: string) {
    super("redirect");
  }
}
class NotFound extends Error {}

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirected(to);
  },
  notFound: () => {
    throw new NotFound();
  },
}));

async function signedInAs(person: { id: string }): Promise<void> {
  browser.cookies = new CookieJar({ ural_session: await signIn(person) });
}

beforeEach(async () => {
  await emptyDatabase();
  browser.cookies = new CookieJar();
});

describe("getPerson", () => {
  test("gives the signed-in person", async () => {
    const ada = await addPerson({ name: "Ada" });
    await signedInAs(ada);

    expect(await getPerson()).toMatchObject({ id: ada.id, name: "Ada", isAdmin: false });
  });

  test("gives the admin too: an admin is a person", async () => {
    const admin = await addAdmin();
    await signedInAs(admin);

    expect(await getPerson()).toMatchObject({ id: admin.id, isAdmin: true });
  });

  test("is null for someone who is not signed in, and sends them nowhere", async () => {
    await addPerson();

    await expect(getPerson()).resolves.toBeNull();
  });

  test("is null for a cookie that is not a session", async () => {
    browser.cookies = new CookieJar({ ural_session: "x".repeat(43) });

    await expect(getPerson()).resolves.toBeNull();
  });

  test("is null for a person who was turned off", async () => {
    const ada = await addPerson();
    await signedInAs(ada);
    await testDb().update(people).set({ active: false }).where(eq(people.id, ada.id));

    await expect(getPerson()).resolves.toBeNull();
  });

  test("is null once the person's sessions were revoked", async () => {
    const ada = await addPerson();
    await signedInAs(ada);
    await revokeSessions(ada.id);

    await expect(getPerson()).resolves.toBeNull();
  });
});

describe("getAdmin", () => {
  test("gives the signed-in admin", async () => {
    const admin = await addAdmin();
    await signedInAs(admin);

    expect(await getAdmin()).toMatchObject({ id: admin.id, isAdmin: true });
  });

  test("answers not found to a signed-in person who is not the admin", async () => {
    await addAdmin();
    await signedInAs(await addPerson());

    await expect(getAdmin()).rejects.toBeInstanceOf(NotFound);
  });

  test("is null for someone who is not signed in: no redirect, and no hint that the page exists", async () => {
    await addAdmin();

    await expect(getAdmin()).resolves.toBeNull();
  });

  test("is null for an admin whose sessions were revoked", async () => {
    const admin = await addAdmin();
    await signedInAs(admin);
    await revokeSessions(admin.id);

    await expect(getAdmin()).resolves.toBeNull();
  });

  test("is not fooled by a made-up cookie", async () => {
    await addAdmin();
    browser.cookies = new CookieJar({ ural_session: "x".repeat(43), is_admin: "true" });

    await expect(getAdmin()).resolves.toBeNull();
  });
});
