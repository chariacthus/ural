import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { canonicalKey, hashKey } from "./keys";

/*
 * The first admin (PLAN.md section 8.9): if no admin exists yet, one is
 * created from OWNER_KEY. After that OWNER_KEY is never used again, even if
 * its value changes.
 */

/**
 * The owner's key is the only key a person chooses, so it is the only one
 * worth guessing. A very short one is refused outright.
 */
export const MIN_OWNER_KEY_LENGTH = 12;

// Once this server process has dealt with the question there is nothing left to do.
let settled = false;

export async function ensureOwner(): Promise<void> {
  if (settled) return;

  const ownerKey = env.OWNER_KEY;
  if (!ownerKey) return;

  if (canonicalKey(ownerKey).length < MIN_OWNER_KEY_LENGTH) {
    console.error(
      `[ural] OWNER_KEY is shorter than ${MIN_OWNER_KEY_LENGTH} characters, so no admin was created. Set a longer one.`,
    );
    settled = true;
    return;
  }

  const db = getDb();
  const [admin] = await db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.isAdmin, true))
    .limit(1);

  if (!admin) {
    // Two first requests at once both try this; the unique key hash lets one
    // win. If the key already belongs to someone, that person becomes the admin.
    await db
      .insert(people)
      .values({ name: "owner", keyHash: hashKey(ownerKey), isAdmin: true })
      .onConflictDoUpdate({ target: people.keyHash, set: { isAdmin: true, active: true } });
  }

  settled = true;
}
