import { json, route } from "@/lib/api/route";
import { listChats } from "@/lib/chat/store";

/** GET /api/chats: the person's chats, most recently updated first. */
export const GET = route({ access: "person" }, async ({ person }) => {
  return json({ chats: await listChats(person.id) });
});
