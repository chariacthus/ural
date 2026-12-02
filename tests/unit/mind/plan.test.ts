import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { answerEvents, type AnswerInput } from "@/lib/chat/answer";
import type { StreamEvent } from "@/lib/chat/contract";
import { PLAN_MARK, planMessages, readPlan } from "@/lib/search/plan";
import type { Turn } from "@/lib/search/trigger";
import { start as startModels } from "../../mocks/openrouter-server.mjs";
import { start as startSearch } from "../../mocks/tavily-server.mjs";

/*
 * The search query for a message that leans on the conversation (PLAN.md
 * section 8.3), and the whole decision as `answerEvents` makes it, against
 * the stand-ins for the models and for the search service.
 */

const FOOTBALL: Turn[] = [
  { role: "user", content: "what is liverpool's current place in the premier league" },
  { role: "assistant", content: "Liverpool are 4th with 21 points from 11 games [5]." },
];
const TODAY = new Date("2026-12-02T10:00:00Z");

describe("the request for a search query", () => {
  it("shows the model the conversation and the latest message", () => {
    const [system, user] = planMessages({ text: "when is their next game", history: FOOTBALL, mustSearch: false, today: TODAY });
    expect(system.content).toContain(PLAN_MARK);
    expect(system.content).toContain("Today is Wednesday, 2 December 2026");
    expect(system.content).toContain("reply with exactly: NONE");
    expect(user.content).toContain("User: what is liverpool's current place in the premier league");
    expect(user.content).toContain("Assistant: Liverpool are 4th");
    expect(String(user.content).endsWith("Latest message from the user:\nwhen is their next game")).toBe(true);
  });

  it("does not offer NONE when the search was asked for", () => {
    const [system] = planMessages({ text: "okay idid", history: FOOTBALL, mustSearch: true, today: TODAY });
    expect(system.content).not.toContain("NONE");
  });

  it("reads the answer", () => {
    expect(readPlan("Liverpool next match December 2026")).toEqual({ kind: "query", query: "Liverpool next match December 2026" });
    expect(readPlan('\n  "Liverpool next match".\nBecause the user asked.')).toEqual({ kind: "query", query: "Liverpool next match" });
    expect(readPlan("Query: liverpool fixtures")).toEqual({ kind: "query", query: "liverpool fixtures" });
    expect(readPlan("NONE")).toEqual({ kind: "none" });
    expect(readPlan("none.")).toEqual({ kind: "none" });
    expect(readPlan("")).toEqual({ kind: "failed" });
    // A model that started chatting instead of writing a query.
    expect(readPlan(`I cannot browse the web, but ${"here is a thought ".repeat(10)}`)).toEqual({ kind: "failed" });
  });
});

describe("what is searched for", () => {
  let models: { url: string; close: () => Promise<void> | void };
  let search: { url: string; close: () => Promise<void> | void };

  beforeAll(async () => {
    models = await startModels({ port: 0 });
    search = await startSearch({ port: 0 });
    process.env.OPENROUTER_BASE_URL = `${models.url}/api/v1`;
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
    process.env.TAVILY_BASE_URL = search.url;
    process.env.TAVILY_API_KEY = "test-tavily-key";
  });
  afterAll(async () => {
    await models.close();
    await search.close();
  });
  beforeEach(async () => {
    await fetch(`${models.url}/__mock/reset`, { method: "POST" });
    await fetch(`${search.url}/__mock/reset`, { method: "POST" });
  });

  /** Answers one message; returns what was searched for and what happened. */
  async function ask(text: string, options: Partial<AnswerInput> = {}) {
    const events: StreamEvent[] = [];
    const input: AnswerInput = {
      chat: null,
      isNew: false,
      text,
      attachments: [],
      webRequested: false,
      requestedModel: undefined,
      system: "You are ural.",
      history: [],
      personRef: "abc",
      signal: new AbortController().signal,
      reply: { text: "", model: null, sources: null },
      save: async () => true,
      remember: async () => 0,
      ...options,
    };
    for await (const event of answerEvents(input)) events.push(event);
    const { queries } = (await (await fetch(`${search.url}/__mock/requests`)).json()) as { queries: string[] };
    const { requests } = (await (await fetch(`${models.url}/__mock/requests`)).json()) as {
      requests: { query: boolean }[];
    };
    return {
      queries,
      queryRequests: requests.filter((request) => request.query).length,
      answered: events.at(-1)?.type === "done",
      sources: events.some((event) => event.type === "sources"),
      reply: input.reply.text,
    };
  }

  it("a question about something current is searched as it stands, with no extra request", async () => {
    const seen = await ask("what is liverpool's current place in the premier league");
    expect(seen.queries).toEqual(["what is liverpool's current place in the premier league"]);
    expect(seen.queryRequests).toBe(0);
    expect(seen.sources).toBe(true);
    expect(seen.answered).toBe(true);
  });

  it("a follow-up is searched with a query written from the conversation", async () => {
    const seen = await ask("when is their next game", { history: FOOTBALL });
    expect(seen.queryRequests).toBe(1);
    expect(seen.queries).toHaveLength(1);
    expect(seen.queries[0]).toContain("liverpool");
    expect(seen.queries[0]).toContain("next game");
    expect(seen.answered).toBe(true);
    // The answer itself is still to the message, not to the query request.
    expect(seen.reply).toContain("when is their next game");
  });

  it("the owner's conversation: each follow-up is searched for what it means", async () => {
    const afterNextGame: Turn[] = [
      ...FOOTBALL,
      { role: "user", content: "when is their next game" },
      { role: "assistant", content: "I don't have Liverpool's next scheduled match." },
    ];
    const third = await ask("cant you do that [[plan:Liverpool next match December 2026]]", { history: afterNextGame });
    expect(third.queries).toEqual(["Liverpool next match December 2026"]);

    await fetch(`${search.url}/__mock/reset`, { method: "POST" });
    const fourth = await ask("okay idid", {
      webRequested: true,
      history: [
        ...afterNextGame,
        { role: "user", content: "cant you do that" },
        { role: "assistant", content: "Not without the web." },
      ],
    });
    // Never the bare words "okay idid": the query carries what was being asked.
    expect(fourth.queries).toHaveLength(1);
    expect(fourth.queries[0]).not.toBe("okay idid");
    expect(fourth.queries[0]).toContain("cant you do that");
  });

  it("a follow-up that needs nothing from the web is not searched", async () => {
    const seen = await ask("which of them do you like more [[plan-none]]", { history: FOOTBALL });
    expect(seen.queryRequests).toBe(1);
    expect(seen.queries).toEqual([]);
    expect(seen.answered).toBe(true);
  });

  it("thanks are not searched and cost no extra request", async () => {
    const seen = await ask("thanks a lot!", { history: FOOTBALL });
    expect(seen.queries).toEqual([]);
    expect(seen.queryRequests).toBe(0);
  });

  it("when the query cannot be written, a search that was asked for still happens", async () => {
    for (const directive of ["[[plan-down]]", "[[plan-chatty]]"]) {
      await fetch(`${search.url}/__mock/reset`, { method: "POST" });
      const seen = await ask(`when is their next game ${directive}`, { history: FOOTBALL });
      expect(seen.queries, directive).toHaveLength(1);
      expect(seen.queries[0], directive).toContain("what is liverpool's current place in the premier league");
      expect(seen.answered, directive).toBe(true);
    }
  });

  it("and one that was only a maybe does not", async () => {
    const seen = await ask("cant you do that [[plan-down]]", { history: FOOTBALL });
    expect(seen.queries).toEqual([]);
    expect(seen.answered).toBe(true);
  });

  it("the model itself asks for a search when no rule saw the need", async () => {
    const seen = await ask("where is liverpool in the league [[search:Liverpool Premier League position]]", {
      history: [
        { role: "user", content: "hey" },
        { role: "assistant", content: "hey" },
      ],
    });
    expect(seen.queries).toEqual(["Liverpool Premier League position"]);
    expect(seen.queryRequests).toBe(0);
    expect(seen.sources).toBe(true);
    expect(seen.answered).toBe(true);
    // What is shown is the answer given with the results, never the request for them.
    expect(seen.reply).toContain("Mock answer");
    expect(seen.reply).not.toContain("search>");
  });

  it("words around the request are kept apart from the answer, and the tag never shows", async () => {
    const seen = await ask("where is liverpool in the league [[search-wordy:Liverpool position]]");
    expect(seen.queries).toEqual(["Liverpool position"]);
    expect(seen.reply).toMatch(/^Let me look that up\.\n\n\*\*Mock answer\.\*\*/);
    expect(seen.reply).not.toContain("search>");
    expect(seen.reply).not.toContain("One moment.");
  });

  it("is not told how to ask where it may not search: private mode, an emergency, no search service", async () => {
    const wish = "[[search:something]]";
    const privateChat = { id: "c1", title: "t", privateMode: true, updatedAt: new Date().toISOString() };
    const inPrivate = await ask(`where is liverpool in the league ${wish}`, { chat: privateChat });
    expect(inPrivate.queries).toEqual([]);
    expect(inPrivate.reply).toContain("Mock answer");

    const emergency = await ask(`my friend is not breathing ${wish}`);
    expect(emergency.queries).toEqual([]);
    expect(emergency.reply).toContain("Mock answer");

    vi.stubEnv("TAVILY_API_KEY", "");
    const noService = await ask(`where is liverpool in the league ${wish}`);
    expect(noService.queries).toEqual([]);
    expect(noService.reply).toContain("Mock answer");
  });

  it("a question about now in a conversation gets its query from the conversation", async () => {
    const seen = await ask("now in 2026?", {
      history: [
        { role: "user", content: "where is liverpool in the league" },
        { role: "assistant", content: "Liverpool are top of the Premier League." },
      ],
    });
    expect(seen.queryRequests).toBe(1);
    expect(seen.queries).toHaveLength(1);
    expect(seen.queries[0]).toContain("where is liverpool in the league");
  });

  it("an ordinary question and an emergency are not searched", async () => {
    expect((await ask("why is the sky blue")).queries).toEqual([]);
    expect((await ask("my friend is not breathing right now, what do I do", { webRequested: true })).queries).toEqual([]);
  });
});
