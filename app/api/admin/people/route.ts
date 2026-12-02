import { z } from "zod";
import { createPerson, listPeople } from "@/lib/admin/people";
import { PersonName } from "@/lib/admin/schema";
import { json, route } from "@/lib/api/route";

/** GET /api/admin/people: everyone, oldest first. */
export const GET = route({ access: "admin" }, async () => {
  return json({ people: await listPeople() });
});

/**
 * POST /api/admin/people { name }: creates a person and returns their key.
 * The key is in this one response and nowhere else, ever.
 */
export const POST = route(
  { access: "admin", body: z.object({ name: PersonName }) },
  async ({ body }) => {
    return json(await createPerson(body.name), { status: 201 });
  },
);
