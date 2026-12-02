import { z } from "zod";
import { empty, json, route } from "@/lib/api/route";
import { getChatWithMessages } from "@/lib/chat/store";

const Id = z.uuid();

/** GET /api/chats/[id]/messages: a chat and all its messages, oldest first. 404 if it is not this person's. */
export const GET = route<"person", undefined, { id: string }>(
  { access: "person" },
  async ({ params, person }) => {
    if (!Id.safeParse(params.id).success) return empty(404);

    const saved = await getChatWithMessages(person.id, params.id);
    return saved ? json(saved) : empty(404);
  },
);
