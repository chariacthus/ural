import { eq } from "drizzle-orm";
import { z } from "zod";
import { empty, route } from "@/lib/api/route";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";

/** PATCH /api/settings { soundOn }: whether the intro plays its sound. */
export const PATCH = route(
  { access: "person", body: z.object({ soundOn: z.boolean() }) },
  async ({ person, body }) => {
    await getDb().update(people).set({ soundOn: body.soundOn }).where(eq(people.id, person.id));
    return empty(204);
  },
);
