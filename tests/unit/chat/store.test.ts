import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import {
  deleteAllChats,
  deleteChat,
  getChatWithMessages,
  listChats,
  saveTurn,
  searchChats,
} from "@/lib/chat/store";
import { emptyDatabase } from "../helpers/db";
import { addChat, addPerson, countMessages, storedChat, storedChats, storedMessages } from "./helpers";

/*
 * lib/chat/store.ts with a real database: what deleting means. A deleted
 * chat's messages and title are gone for good (PLAN.md section 10), and only
 * an empty marker stays so that a late answer cannot bring the chat back.
 */

const TALK = [
  { role: "user" as const, content: "where is the secret waterfall" },
  { role: "assistant" as const, content: "behind the third ridge" },
];

let me: string;
let other: string;

beforeEach(async () => {
  await emptyDatabase();
  me = await addPerson("me");
  other = await addPerson("someone else");
});

describe("deleteChat", () => {
  test("removes the chat's messages and its title, and hides the chat", async () => {
    const chat = await addChat(me, { title: "The waterfall", messages: TALK });

    expect(await deleteChat(me, chat)).toBe(true);

    expect(await storedMessages(chat)).toEqual([]);
    expect((await storedChat(chat)).title).toBe("");
    expect(await listChats(me)).toEqual([]);
    expect(await getChatWithMessages(me, chat)).toBeNull();
    expect(await searchChats(me, "waterfall")).toEqual([]);
  });

  test("leaves the person's other chats alone", async () => {
    const gone = await addChat(me, { title: "Gone", messages: TALK });
    const kept = await addChat(me, { title: "Kept", messages: TALK });

    await deleteChat(me, gone);

    expect((await listChats(me)).map((chat) => chat.id)).toEqual([kept]);
    expect(await storedMessages(kept)).toHaveLength(2);
  });

  test("cannot delete someone else's chat, and takes none of its messages", async () => {
    const theirs = await addChat(other, { title: "Theirs", messages: TALK });

    expect(await deleteChat(me, theirs)).toBe(false);

    expect(await storedMessages(theirs)).toHaveLength(2);
    expect((await storedChat(theirs)).title).toBe("Theirs");
    expect((await listChats(other)).map((chat) => chat.id)).toEqual([theirs]);
  });

  test("a chat that does not exist is simply not there", async () => {
    expect(await deleteChat(me, randomUUID())).toBe(false);
  });

  test("deleting twice is not an error; the second time there is nothing to delete", async () => {
    const chat = await addChat(me, { messages: TALK });

    expect(await deleteChat(me, chat)).toBe(true);
    expect(await deleteChat(me, chat)).toBe(false);
  });

  test("an answer that arrives after the chat was deleted is not saved", async () => {
    const chat = await addChat(me, { messages: TALK });
    await deleteChat(me, chat);

    await expect(
      saveTurn({
        personId: me,
        chat: { id: chat, isNew: false, title: "A chat", privateMode: false },
        user: { content: "a late question", attachments: null },
        assistant: { content: "a late answer", model: "some/model:free", sources: null },
      }),
    ).rejects.toThrow();

    expect(await countMessages()).toBe(0);
  });
});

describe("deleteAllChats", () => {
  test("removes every chat row of the person, also the markers of chats deleted earlier", async () => {
    const first = await addChat(me, { messages: TALK });
    await addChat(me, { messages: TALK });
    await deleteChat(me, first);

    expect(await deleteAllChats(me)).toBe(2);

    expect(await storedChats()).toEqual([]);
    expect(await countMessages()).toBe(0);
  });

  test("leaves everyone else's chats alone", async () => {
    await addChat(me, { messages: TALK });
    const theirs = await addChat(other, { messages: TALK });

    await deleteAllChats(me);

    expect((await storedChats()).map((chat) => chat.id)).toEqual([theirs]);
    expect(await storedMessages(theirs)).toHaveLength(2);
  });
});
