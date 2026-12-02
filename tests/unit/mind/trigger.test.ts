import { describe, expect, it } from "vitest";
import {
  looksLikeEmergency,
  looksTimeSensitive,
  searchQuery,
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
    expect(shouldSearch({ text, webRequested: true, auto: true })).toBe(false);
  });

  it("searches on request, and by itself only when allowed to", () => {
    expect(shouldSearch({ text: "tell me a joke", webRequested: true, auto: false })).toBe(true);
    expect(shouldSearch({ text: "latest news", webRequested: false, auto: true })).toBe(true);
    expect(shouldSearch({ text: "latest news", webRequested: false, auto: false })).toBe(false);
    expect(shouldSearch({ text: "tell me a joke", webRequested: false, auto: true })).toBe(false);
  });

  it("makes a one-line query of sensible length", () => {
    expect(searchQuery("  latest\n\nnews  today ")).toBe("latest news today");
    const long = searchQuery("word ".repeat(300));
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long.endsWith("word")).toBe(true);
  });
});
