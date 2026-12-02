import { z } from "zod";
import { empty, json, route } from "@/lib/api/route";
import { ChatChange } from "@/lib/chat/contract";
import { changeChat, deleteChat } from "@/lib/chat/store";

const Id = z.uuid();

/**
 * PATCH /api/chats/[id] { title?, privateMode? }: rename a chat or switch its
 * private mode. 404 if the chat is not this person's.
 */
export const PATCH = route<"person", typeof ChatChange, { id: string }>(
  { access: "person", body: ChatChange },
  async ({ params, body, person }) => {
    if (!Id.safeParse(params.id).success) return empty(404);

    const chat = await changeChat(person.id, params.id, body);
    return chat ? json({ chat }) : empty(404);
  },
);

/** DELETE /api/chats/[id]: 204 once the chat is gone, 404 if it is not this person's. */
export const DELETE = route<"person", undefined, { id: string }>(
  { access: "person" },
  async ({ params, person }) => {
    if (!Id.safeParse(params.id).success) return empty(404);

    return (await deleteChat(person.id, params.id)) ? empty(204) : empty(404);
  },
);
