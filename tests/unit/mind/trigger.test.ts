import { describe, expect, it } from "vitest";
import {
  looksLikeEmergency,
  looksTimeSensitive,
  searchQuery,
  shouldOfferSearch,
  shouldSearch,
} from "@/lib/search/trigger";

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

  it("never searches for an emergency, even when the web chip is on", () => {
    const text = "there is a fire in my building right now, latest news?";
    expect(shouldSearch({ text, webRequested: true })).toBe(false);
    expect(shouldOfferSearch(text)).toBe(false);
  });

  it("searches only when the person asked for it, never by itself", () => {
    expect(shouldSearch({ text: "tell me a joke", webRequested: true })).toBe(true);
    expect(shouldSearch({ text: "latest news", webRequested: true })).toBe(true);
    expect(shouldSearch({ text: "latest news", webRequested: false })).toBe(false);
    expect(shouldSearch({ text: "   ", webRequested: true })).toBe(false);
  });

  it("offers a search for a question about something current, and for nothing else", () => {
    expect(shouldOfferSearch("what is the latest news")).toBe(true);
    expect(shouldOfferSearch("hvad sker der i dag")).toBe(true);
    expect(shouldOfferSearch("tell me a joke")).toBe(false);
    expect(shouldOfferSearch("")).toBe(false);
  });

  it("makes a one-line query of sensible length", () => {
    expect(searchQuery("  latest\n\nnews  today ")).toBe("latest news today");
    const long = searchQuery("word ".repeat(300));
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long.endsWith("word")).toBe(true);
  });
});
