import { eq } from "drizzle-orm";
import { hashKey } from "@/lib/auth/keys";
import { createSession } from "@/lib/auth/session";
import { people, sessions } from "@/lib/db/schema";
import { testDb } from "./db";

/*
 * People and sessions for tests to work with. Keys here are plain words: a
 * test key only has to be unique, not secret.
 */

let counter = 0;

type NewPerson = {
  name?: string;
  key?: string;
  isAdmin?: boolean;
  active?: boolean;
  introSeenAt?: Date | null;
  soundOn?: boolean;
  createdAt?: Date;
};

export type TestPerson = { id: string; name: string; key: string };

/** Inserts a person and returns their id and the key they would type. */
export async function addPerson(options: NewPerson = {}): Promise<TestPerson> {
  counter += 1;
  const { key = `test key ${counter}`, name = `person ${counter}`, ...rest } = options;
  const [row] = await testDb()
    .insert(people)
    .values({ name, keyHash: hashKey(key), ...rest })
    .returning({ id: people.id });
  return { id: row.id, name, key };
}

export function addAdmin(options: NewPerson = {}): Promise<TestPerson> {
  return addPerson({ name: "the admin", ...options, isAdmin: true });
}

/** Signs a person in and returns the token their browser would hold. */
export function signIn(person: { id: string }): Promise<string> {
  return createSession(person.id);
}

export async function personRow(id: string) {
  const [row] = await testDb().select().from(people).where(eq(people.id, id));
  return row;
}

export function sessionRows(personId: string) {
  return testDb().select().from(sessions).where(eq(sessions.personId, personId));
}

/**
 * True if the text appears in any column of any row of people or sessions.
 * Used to show that a key or a token is never stored in readable form.
 */
export async function isStoredAnywhere(text: string): Promise<boolean> {
  const rows = [
    ...(await testDb().select().from(people)),
    ...(await testDb().select().from(sessions)),
  ];
  return JSON.stringify(rows).includes(text);
}
