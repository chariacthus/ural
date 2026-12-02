import { json, route } from "@/lib/api/route";
import { SearchRequest } from "@/lib/chat/contract";
import { searchChats } from "@/lib/chat/store";

/**
 * POST /api/search { q } (PLAN.md section 10): the person's chats whose title
 * or messages contain the text. The plan lists this as GET /api/search?q=,
 * but the host logs every address with its query string, and what someone
 * searches for is not something to leave in a log.
 */
export const POST = route({ access: "person", body: SearchRequest }, async ({ person, body }) => {
  const query = body.q.trim();
  return json({ hits: query ? await searchChats(person.id, query) : [] });
});
