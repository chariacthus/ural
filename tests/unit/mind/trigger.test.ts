import { describe, expect, it } from "vitest";
import {
  fallbackQuery,
  isSmallTalk,
  leansOnConversation,
  looksLikeEmergency,
  looksTimeSensitive,
  searchNeed,
  searchQuery,
  type Turn,
} from "@/lib/search/trigger";

/** A conversation that is about something current: the answer cites the web. */
const FOOTBALL: Turn[] = [
  { role: "user", content: "what is liverpool's current place in the premier league" },
  { role: "assistant", content: "Liverpool are 4th with 21 points from 11 games [5]." },
];
const PAINTING: Turn[] = [
  { role: "user", content: "how do I mix a warm grey in oil paint" },
  { role: "assistant", content: "Mix burnt umber into ultramarine and add white." },
];

describe("when ural searches the web (PLAN.md section 8.3)", () => {
  it.each([
    "who is winning the election",
    "what is the latest news about the Mars mission?",
    "bitcoin price",
    "Hvad er de seneste nyheder?",
    "hvem vinder kampen i dag",
    "What is happening in Kyiv right now?",
    "hvad sker der nu i Folketinget?",
    "Wie ist das Wetter heute?",
    "¿Quién gana las elecciones?",
    "when is their next game",
    "when do they play",
    "what time does the match start",
    "hvornår spiller de",
    "premier league standings",
  ])("searches for: %s", (text) => {
    expect(looksTimeSensitive(text)).toBe(true);
  });

  it.each([
    "write a lua script that makes my character fly",
    "explain how a for loop works",
    "now and then I like to paint",
    "the description of the award ceremony was priceless",
    "nu skal du høre en historie",
    "what is the capital of France",
    "I was reviewing my warranty",
  ])("does not search for: %s", (text) => {
    expect(looksTimeSensitive(text)).toBe(false);
  });

  it.each([
    "there's a bear in front of me",
    "my dad is not breathing",
    "der er ild i køkkenet",
    "I think someone is following me",
    "han trækker ikke vejret",
  ])("treats as an emergency: %s", (text) => {
    expect(looksLikeEmergency(text)).toBe(true);
  });

  it("a question about now, or about this year, is about something current", () => {
    const today = new Date("2026-12-02T10:00:00Z");
    for (const text of ["now in 2026?", "and now?", "who won the 2027 final", "hvad med nu?"]) {
      expect(looksTimeSensitive(text, today), text).toBe(true);
    }
    for (const text of ["what happened in 1999", "I'm leaving now", "room 2026b is free"]) {
      expect(looksTimeSensitive(text, today), text).toBe(false);
    }
  });

  it("never searches for an emergency, even when the web chip is on", () => {
    const text = "there is a fire in my building right now, latest news?";
    expect(searchNeed({ text, webRequested: true, history: [] })).toBe("no");
    expect(searchNeed({ text, webRequested: false, history: FOOTBALL })).toBe("no");
  });

  it("searches by itself for something current, and always when the web chip is on", () => {
    expect(searchNeed({ text: "latest news", webRequested: false, history: [] })).toBe("yes");
    expect(searchNeed({ text: "tell me a joke", webRequested: true, history: [] })).toBe("yes");
    expect(searchNeed({ text: "tell me a joke", webRequested: false, history: [] })).toBe("no");
    expect(searchNeed({ text: "   ", webRequested: true, history: [] })).toBe("no");
  });

  it("may search for a follow-up in a conversation that is about something current", () => {
    expect(searchNeed({ text: "cant you do that", webRequested: false, history: FOOTBALL })).toBe("maybe");
    expect(searchNeed({ text: "ok", webRequested: false, history: FOOTBALL })).toBe("maybe");
    // The same words after a conversation about something else are just talk.
    expect(searchNeed({ text: "cant you do that", webRequested: false, history: PAINTING })).toBe("no");
    // Thanks need no search, whatever came before.
    expect(searchNeed({ text: "thanks a lot!", webRequested: false, history: FOOTBALL })).toBe("no");
  });

  it("does not search by itself in a private chat, only on request", () => {
    const asked = { text: "latest news", history: FOOTBALL, privateMode: true };
    expect(searchNeed({ ...asked, webRequested: false })).toBe("no");
    expect(searchNeed({ ...asked, webRequested: true })).toBe("yes");
  });

  it("knows a message that leans on the conversation from one that stands alone", () => {
    expect(leansOnConversation("when is their next game")).toBe(true);
    expect(leansOnConversation("okay idid")).toBe(true);
    expect(leansOnConversation("and tomorrow?")).toBe(true);
    expect(leansOnConversation("what is the weather in Copenhagen tomorrow")).toBe(false);
    expect(leansOnConversation("who won the formula one race this weekend")).toBe(false);
    expect(leansOnConversation("hvad er de seneste nyheder fra Folketinget")).toBe(false);
  });

  it("knows small talk", () => {
    for (const text of ["thanks", "Thank you very much!", "lol nice", "tak", "thanks bro"]) {
      expect(isSmallTalk(text), text).toBe(true);
    }
    for (const text of ["ok", "yes do it", "thanks, and when is the next one?", ""]) {
      expect(isSmallTalk(text), text).toBe(false);
    }
  });

  it("without a model, a follow-up is searched together with the question it follows", () => {
    expect(fallbackQuery("when is their next game", FOOTBALL)).toBe(
      "what is liverpool's current place in the premier league when is their next game",
    );
    const further: Turn[] = [
      ...FOOTBALL,
      { role: "user", content: "when is their next game" },
      { role: "assistant", content: "I don't have that." },
      { role: "user", content: "thanks" },
      { role: "assistant", content: "You're welcome." },
    ];
    // Goes back past small talk to the last question that stands on its own.
    expect(fallbackQuery("okay idid", further)).toBe(
      "what is liverpool's current place in the premier league when is their next game okay idid",
    );
    expect(fallbackQuery("latest news", [])).toBe("latest news");
  });

  it("makes a one-line query of sensible length", () => {
    expect(searchQuery("  latest\n\nnews  today ")).toBe("latest news today");
    const long = searchQuery("word ".repeat(300));
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long.endsWith("word")).toBe(true);
  });
});
