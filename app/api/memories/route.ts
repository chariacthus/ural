import { z } from "zod";
import { empty, json, route } from "@/lib/api/route";
import { deleteMemory, listMemories } from "@/lib/memory/store";

/** GET /api/memories: what ural remembers about the person, newest first. */
export const GET = route({ access: "person" }, async ({ person }) => {
  return json({ memories: await listMemories(person.id) });
});

/** DELETE /api/memories { id }: forgets one memory. */
export const DELETE = route(
  { access: "person", body: z.object({ id: z.uuid() }) },
  async ({ person, body }) => {
    return (await deleteMemory(person.id, body.id)) ? empty(204) : empty(404);
  },
);
