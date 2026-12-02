import { describe, expect, it } from "vitest";
import { createTagStripper } from "@/lib/memory/tags";

/** Runs a whole answer through the stripper in the given pieces. */
function strip(pieces: string[]) {
  const tags = createTagStripper();
  let shown = "";
  for (const piece of pieces) shown += tags.push(piece);
  shown += tags.flush();
  return { shown, memories: tags.memories(), forgets: tags.forgets() };
}

/** A small seeded generator, so the random splits are the same on every run. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const ANSWERS = [
  "Noted, tea it is.\n\n<memory>likes tea</memory>",
  "Sure.<memory>lives in Aarhus</memory><memory>has a dog called Bo</memory>",
  "Done, forgotten.\n<forget>likes tea</forget>",
  "Use a < b and x <= y in the loop, then <b>bold</b> and <mem> is not a tag.",
  "Mid <memory>plays chess</memory> sentence continues here.",
  "Upper case works too. <MEMORY>speaks Danish</MEMORY>",
  "```html\n<main><memo>x</memo></main>\n```\nThat is the markup.",
];

describe("memory tags in a streamed answer (PLAN.md section 8.6)", () => {
  it("removes the tags and collects what was in them", () => {
    const result = strip([ANSWERS[0]]);
    expect(result.shown).toBe("Noted, tea it is.");
    expect(result.memories).toEqual(["likes tea"]);
  });

  it("takes out a request to search the web and reports it as soon as its tag has closed", () => {
    const tags = createTagStripper();
    expect(tags.push("<search>Liverpool league ")).toBe("");
    expect(tags.search()).toBeNull();
    expect(tags.push("table</search> and more")).toBe(" and more".trimEnd());
    expect(tags.search()).toBe("Liverpool league table");
    expect(tags.memories()).toEqual([]);
  });

  it("can end the reply at a request to search, so nothing after it is shown", () => {
    const tags = createTagStripper({ endAtSearch: true });
    expect(tags.push("Let me look.\n\n<search>Liverpool table</search>\n\nOne mo")).toBe("Let me look.");
    expect(tags.push("ment.")).toBe("");
    expect(tags.flush()).toBe("");
    expect(tags.search()).toBe("Liverpool table");
  });

  it("a reply that stops after the query is still a request to search", () => {
    const tags = createTagStripper();
    expect(tags.push("<search>Liverpool league table")).toBe("");
    expect(tags.flush()).toBe("");
    expect(tags.search()).toBe("Liverpool league table");
  });

  it("collects forget requests separately", () => {
    const result = strip([ANSWERS[2]]);
    expect(result.shown).toBe("Done, forgotten.");
    expect(result.forgets).toEqual(["likes tea"]);
    expect(result.memories).toEqual([]);
  });

  it("leaves ordinary angle brackets and look-alike tags alone", () => {
    expect(strip([ANSWERS[3]]).shown).toBe(ANSWERS[3]);
    expect(strip([ANSWERS[6]]).shown).toBe(ANSWERS[6]);
  });

  it("keeps at most two memories per reply, each on one line and at most 200 characters", () => {
    const many = "ok<memory>a</memory><memory>b\n  b</memory><memory>c</memory>";
    expect(strip([many]).memories).toEqual(["a", "b b"]);
    const long = strip([`ok<memory>${"x".repeat(300)}</memory>`]).memories[0];
    expect(long).toHaveLength(200);
  });

  it("drops an unclosed tag at the very end without showing or saving it", () => {
    const result = strip(["Fine.\n<memory>likes te"]);
    expect(result.shown).toBe("Fine.");
    expect(result.memories).toEqual([]);
  });

  it("shows a half-written tag start that never became a tag", () => {
    expect(strip(["a <mem"]).shown).toBe("a <mem");
  });

  it("shows the text again when an opening tag is never closed in a long answer", () => {
    const text = `Start <memory>${"word ".repeat(120)}end`;
    expect(strip([text]).shown).toContain("word word");
  });

  it("gives the same result however the answer is split into pieces", () => {
    for (const answer of ANSWERS) {
      const whole = strip([answer]);
      for (let cut = 1; cut < answer.length; cut++) {
        expect(strip([answer.slice(0, cut), answer.slice(cut)]), `split at ${cut}`).toEqual(whole);
      }
      const random = seeded(answer.length);
      for (let round = 0; round < 40; round++) {
        const pieces: string[] = [];
        for (let at = 0; at < answer.length; ) {
          const size = 1 + Math.floor(random() * 6);
          pieces.push(answer.slice(at, at + size));
          at += size;
        }
        expect(strip(pieces)).toEqual(whole);
      }
    }
  });

  it("never lets a tag reach the screen, whatever the split", () => {
    for (const answer of ANSWERS.slice(0, 3)) {
      for (let cut = 1; cut < answer.length; cut++) {
        const { shown } = strip([answer.slice(0, cut), answer.slice(cut)]);
        expect(shown).not.toMatch(/<\/?(memory|forget)/i);
      }
    }
  });
});
