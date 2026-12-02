import { and, eq, isNull, sql } from "drizzle-orm";
import { empty, route } from "@/lib/api/route";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";

/** POST /api/intro-seen: the intro has played to its end, so it will not play by itself again. */
export const POST = route({ access: "person" }, async ({ person }) => {
  await getDb()
    .update(people)
    .set({ introSeenAt: sql`now()` })
    .where(and(eq(people.id, person.id), isNull(people.introSeenAt)));
  return empty(204);
});
