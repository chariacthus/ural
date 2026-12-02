import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { hashKey } from "./keys";

/*
 * The first admin (PLAN.md section 8.9): if no admin exists yet, one is
 * created from OWNER_KEY. After that OWNER_KEY is never used again, even if
 * its value changes.
 */

// Once this server process has seen an admin there is nothing left to do.
let settled = false;

export async function ensureOwner(): Promise<void> {
  if (settled) return;

  const ownerKey = env.OWNER_KEY;
  if (!ownerKey) return;

  const db = getDb();
  const [admin] = await db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.isAdmin, true))
    .limit(1);

  if (!admin) {
    // Two first requests at once both try this; the unique key hash lets one win.
    await db
      .insert(people)
      .values({ name: "owner", keyHash: hashKey(ownerKey), isAdmin: true })
      .onConflictDoNothing({ target: people.keyHash });
  }

  settled = true;
}
