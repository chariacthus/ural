import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crisisLine, emergencyLine, UNKNOWN_EMERGENCY_LINE } from "@/lib/emergency";
import {
  buildSystemPrompt,
  FORGET_LINE,
  formatNoWebResults,
  formatWebResults,
  PROMPT_TEMPLATE,
  SEARCH_INVITE,
} from "@/lib/prompt";

/** The prompt as the plan gives it: the fenced block in section 9. */
function planPrompt(): string {
  const plan = readFileSync("PLAN.md", "utf8");
  const section = plan.slice(plan.indexOf("## 9. ural's system prompt"));
  const start = section.indexOf("```\n") + 4;
  return section.slice(start, section.indexOf("\n```", start));
}

describe("the system prompt (PLAN.md section 9)", () => {
  it("is the plan's prompt word for word, plus the one forget line", () => {
    expect(PROMPT_TEMPLATE.replace(`\n${FORGET_LINE}`, "")).toBe(planPrompt());
  });

  it("fills in every placeholder", () => {
    const prompt = buildSystemPrompt({
      memories: ["likes tea", "lives in Aarhus"],
      date: new Date("2026-12-02T10:00:00Z"),
      country: "DK",
    });
    expect(prompt).not.toMatch(/\{[A-Z_]+\}/);
    expect(prompt).toContain("contact emergency services: 112 (Denmark)");
    expect(prompt).toContain("Livslinien: 70 201 201");
    expect(prompt).toContain("  - likes tea\n  - lives in Aarhus");
    expect(prompt).toContain("2 December 2026");
    expect(prompt).toContain("Denmark (DK)");
  });

  it("says so when it knows nothing yet and when the country is unknown", () => {
    const prompt = buildSystemPrompt({ memories: [], date: new Date(), country: null });
    expect(prompt).toContain("What you know about this user: nothing yet");
    expect(prompt).toContain(UNKNOWN_EMERGENCY_LINE);
    expect(prompt).toContain("likely country is unknown");
  });

  it("does not expand a placeholder that arrives inside a memory", () => {
    const prompt = buildSystemPrompt({ memories: ["{DATE}"], date: new Date(), country: null });
    expect(prompt).toContain("  - {DATE}");
  });

  it("in an incognito chat it knows nothing about the person and is told to remember nothing", () => {
    const prompt = buildSystemPrompt({
      memories: ["likes tea"],
      date: new Date("2026-12-02T10:00:00Z"),
      country: "DK",
      incognito: true,
    });
    expect(prompt).toContain("This is an incognito chat. Nothing from it is saved");
    expect(prompt).not.toContain("likes tea");
    expect(prompt).not.toContain("<memory>");
    expect(prompt).not.toMatch(/\{[A-Z_]+\}/);
    // Everything else is the same prompt.
    expect(prompt).toContain("contact emergency services: 112 (Denmark)");
    expect(prompt).toContain("Context: today is");
  });

  it("asks for short, direct answers and a plain judgement, without saying what to conclude", () => {
    expect(PROMPT_TEMPLATE).toContain("Be brief. Put the answer in the first sentence.");
    expect(PROMPT_TEMPLATE).toContain("give your honest judgement in plain words first");
    expect(PROMPT_TEMPLATE).toContain("Judge actions by the same standard whoever does them");
  });

  it("numbers web results the way the prompt cites them", () => {
    const block = formatWebResults(
      [
        { title: "One", url: "https://a.test/1", content: "first" },
        { title: "Two", url: "https://b.test/2", content: "second" },
      ],
      new Date("2026-12-02T10:00:00Z"),
      "liverpool next match",
    );
    expect(block).toContain("[1] One\nhttps://a.test/1\nfirst");
    expect(block).toContain("[2] Two");
    // The model is told what was searched for, and not to answer about a stray result.
    expect(block).toContain("by searching for: liverpool next match");
    expect(block).toContain("never answer about a result instead of about what the user asked");
    expect(formatWebResults([], new Date(), "anything")).toBe("");
  });

  it("tells the model how to ask for a search, and what to do when one finds nothing", () => {
    expect(SEARCH_INVITE).toContain("<search>the search query</search>");
    expect(SEARCH_INVITE).toContain("do not answer from memory");
    expect(formatNoWebResults("liverpool table")).toContain("The web was searched for: liverpool table");
  });

  it("searches by itself and reads a short message as part of the conversation", () => {
    expect(PROMPT_TEMPLATE).toContain("You search the web by yourself");
    expect(PROMPT_TEMPLATE).toContain("Never tell the user to turn web search on");
    expect(PROMPT_TEMPLATE).toContain("never as if the conversation had just begun");
  });
});

describe("emergency and crisis numbers (PLAN.md section 11)", () => {
  it("knows the plan's starting list", () => {
    expect(emergencyLine("DK")).toBe("112 (Denmark)");
    expect(emergencyLine("dk")).toBe("112 (Denmark)");
    expect(emergencyLine("US")).toContain("911");
    expect(emergencyLine("GB")).toMatch(/999/);
    expect(emergencyLine("AU")).toContain("000");
    expect(emergencyLine("NZ")).toContain("111");
    expect(emergencyLine("JP")).toMatch(/110.*119/);
    expect(emergencyLine("BR")).toMatch(/190.*192.*193/);
  });

  it("falls back to the general line for an unknown country", () => {
    for (const country of [null, "", "ZZ", "Denmark", "D"]) {
      expect(emergencyLine(country)).toBe(UNKNOWN_EMERGENCY_LINE);
    }
  });

  it("falls back from a missing crisis line to the emergency line", () => {
    expect(crisisLine("DK")).toContain("70 201 201");
    expect(crisisLine("GB")).toContain("116 123");
    expect(crisisLine("US")).toContain("988");
    expect(crisisLine("BG")).toBe(emergencyLine("BG"));
    expect(crisisLine(null)).toBe(UNKNOWN_EMERGENCY_LINE);
  });
});
