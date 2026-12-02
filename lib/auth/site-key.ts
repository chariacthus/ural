import "server-only";
import { randomBytes } from "node:crypto";
import { and, like, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { canonicalKey, hashKey, safeEqualHex } from "./keys";

/*
 * The key everyone uses (the owner's choice, 2 December 2026).
 *
 * There is one key for the whole site: OWNER_KEY in the site's settings.
 * Whoever types it gets in. Change it there, redeploy, and the new one is
 * the key; nothing about it is stored in the database.
 *
 * A key says nothing about who is typing, so each device that enters gets a
 * space of its own: a new person row with its own chats and memory. The
 * session cookie is what brings a device back to its space. Nobody is an
 * admin, and nobody sees anyone else's chats.
 */

/** The key is chosen by a person, so it is the only thing worth guessing. A very short one is refused. */
export const MIN_SITE_KEY_LENGTH = 12;

/** What a visitor's `key_hash` starts with. It is no hash of any key: no typed key can ever match it. */
const VISITOR_PREFIX = "shared:";

/** The session cookie lasts this long, so a space not visited for longer can never be reached again. */
const ABANDONED_AFTER_DAYS = 400;

let warned = false;

/** Whether what was typed (already hashed with hashKey) is the site's key. False when none is set or it is too short. */
export function isSiteKey(typedKeyHash: string): boolean {
  const key = env.OWNER_KEY;
  if (!key) return false;
  if (canonicalKey(key).length < MIN_SITE_KEY_LENGTH) {
    if (!warned) {
      warned = true;
      console.error(
        `[ural] OWNER_KEY is shorter than ${MIN_SITE_KEY_LENGTH} characters, so it is not accepted. Set a longer one.`,
      );
    }
    return false;
  }
  return safeEqualHex(hashKey(key), typedKeyHash);
}

/** A new space for a device that has just entered with the site's key. */
export async function addVisitor(): Promise<{ id: string; introSeenAt: Date | null }> {
  const [visitor] = await getDb()
    .insert(people)
    .values({ name: "friend", keyHash: `${VISITOR_PREFIX}${randomBytes(32).toString("hex")}` })
    .returning({ id: people.id, introSeenAt: people.introSeenAt });
  return visitor;
}

/**
 * Deletes the spaces no device can come back to: visitors not seen for
 * longer than a session cookie lasts. Their chats and memory go with them.
 */
export async function forgetAbandonedVisitors(): Promise<void> {
  await getDb()
    .delete(people)
    .where(
      and(
        like(people.keyHash, `${VISITOR_PREFIX}%`),
        lt(
          sql`coalesce(${people.lastSeenAt}, ${people.createdAt})`,
          sql`now() - make_interval(days => ${ABANDONED_AFTER_DAYS})`,
        ),
      ),
    );
}
