import { describe, expect, it } from "vitest";
import {
  containsPattern,
  EXCERPT_CHARS,
  EXCERPT_LEAD,
  SNIPPET_CHARS,
  snippetAround,
} from "@/lib/chat/search-text";

describe("containsPattern", () => {
  it("wraps the query in wildcards", () => {
    expect(containsPattern("ural")).toBe("%ural%");
  });

  it("escapes the characters that mean something in a pattern", () => {
    expect(containsPattern("100%")).toBe("%100\\%%");
    expect(containsPattern("snake_case")).toBe("%snake\\_case%");
    expect(containsPattern("C:\\temp")).toBe("%C:\\\\temp%");
    expect(containsPattern("%_\\")).toBe("%\\%\\_\\\\%");
  });
});

describe("snippetAround", () => {
  it("returns a short text whole, without ellipses", () => {
    expect(snippetAround("The Ural mountains are old.", "ural")).toBe("The Ural mountains are old.");
  });

  it("puts everything on one line", () => {
    expect(snippetAround("first line\n\n  second\tline  ", "second")).toBe("first line second line");
  });

  it("cuts a long text around the match and marks both cuts", () => {
    const text = `${"a".repeat(300)} needle ${"b".repeat(300)}`;
    const snippet = snippetAround(text, "NEEDLE");

    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).toContain(" needle ");
    expect(snippet.length).toBeLessThanOrEqual(SNIPPET_CHARS + 2);
    expect(snippet.length).toBeGreaterThan(SNIPPET_CHARS - 10);
  });

  it("has no leading ellipsis when the match is near the start", () => {
    const snippet = snippetAround(`A needle ${"b".repeat(300)}`, "needle");
    expect(snippet.startsWith("A needle bbb")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
  });

  it("has no trailing ellipsis when the text ends inside the snippet", () => {
    const snippet = snippetAround(`${"a".repeat(300)} needle.`, "needle");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("needle.")).toBe(true);
  });

  it("falls back to the start of the text when the query is not in it", () => {
    expect(snippetAround("Nothing to see here.", "needle")).toBe("Nothing to see here.");
  });

  it("marks both cuts on an excerpt taken from the middle of a longer message", () => {
    // What the database hands over for a match deep inside a long message.
    const excerpt = `${"a".repeat(EXCERPT_LEAD)}needle${"b".repeat(EXCERPT_CHARS - EXCERPT_LEAD - 6)}`;
    const snippet = snippetAround(excerpt, "needle");

    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).toContain("needle");
  });
});
