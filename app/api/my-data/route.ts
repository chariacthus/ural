import { empty, route } from "@/lib/api/route";
import { deleteAllChats } from "@/lib/chat/store";
import { deleteAllMemories } from "@/lib/memory/store";

/*
 * DELETE /api/my-data: deletes every chat (with its messages) and everything
 * ural remembers about the person (PLAN.md section 10, "Delete"). The rows
 * are removed, not hidden. The person and their key stay.
 *
 * Two statements, and either may be repeated safely: if the second fails,
 * asking again finishes the job.
 */
export const DELETE = route({ access: "person" }, async ({ person }) => {
  await deleteAllChats(person.id);
  await deleteAllMemories(person.id);
  return empty(204);
});
