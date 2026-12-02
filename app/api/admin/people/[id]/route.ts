import { z } from "zod";
import { changePerson } from "@/lib/admin/people";
import { PersonChange } from "@/lib/admin/schema";
import { empty, json, route } from "@/lib/api/route";

const Id = z.uuid();

/**
 * PATCH /api/admin/people/[id] { name?, active? }: rename, turn off, turn on.
 * Turning a person off logs them out everywhere.
 */
export const PATCH = route<"admin", typeof PersonChange, { id: string }>(
  { access: "admin", body: PersonChange },
  async ({ params, body }) => {
    if (!Id.safeParse(params.id).success) return empty(404);

    const result = await changePerson(params.id, body);
    if (result.ok) return json({ person: result.person });
    return result.reason === "not-found" ? empty(404) : empty(409);
  },
);
