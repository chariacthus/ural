import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import {
  MARK_PATH,
  MARK_VIEWBOX,
  UralMark,
  UralWordmark,
  WORDMARK_LETTERS,
  WORDMARK_PATHS,
  WORDMARK_VIEWBOX,
} from "@/components/logo";
import { readProjectFile } from "./helpers/files";

/*
 * components/logo.tsx is a hand-made copy of the drawings in /logo (PLAN.md
 * 13). These tests fail when one changes without the other.
 */

type SvgPath = { id: string | null; d: string };

function attribute(tag: string, name: string): string | null {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

/** The viewBox and the paths of an SVG document, in document order. */
function readSvg(svg: string): { viewBox: string | null; paths: SvgPath[] } {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const paths = (svg.match(/<path\b[^>]*>/g) ?? []).map((tag) => ({
    id: attribute(tag, "id"),
    d: attribute(tag, "d") ?? "",
  }));
  return { viewBox: attribute(root, "viewBox"), paths };
}

const wordmarkFile = readSvg(readProjectFile("logo/ural-wordmark.svg"));
const markFile = readSvg(readProjectFile("logo/ural-mark.svg"));

describe("the wordmark in components/logo.tsx equals logo/ural-wordmark.svg", () => {
  test("the file has the four letter paths u, r, a, l, in that order", () => {
    expect(wordmarkFile.paths.map((path) => path.id)).toEqual(["u", "r", "a", "l"]);
    for (const path of wordmarkFile.paths) expect(path.d).not.toBe("");
  });

  test("every letter's path data is the same", () => {
    const fromFile = Object.fromEntries(wordmarkFile.paths.map((path) => [path.id, path.d]));

    expect(WORDMARK_PATHS).toEqual(fromFile);
  });

  test("the letters are drawn in the order u, r, a, l", () => {
    expect(WORDMARK_LETTERS).toEqual(["u", "r", "a", "l"]);
  });

  test("the viewBox is the same", () => {
    expect(WORDMARK_VIEWBOX).toBe(wordmarkFile.viewBox);
  });

  test("the rendered component draws exactly the file's paths", () => {
    const rendered = readSvg(renderToStaticMarkup(createElement(UralWordmark)));

    expect(rendered.viewBox).toBe(wordmarkFile.viewBox);
    expect(rendered.paths.map((path) => path.d)).toEqual(wordmarkFile.paths.map((path) => path.d));
  });
});

describe("the mark in components/logo.tsx equals logo/ural-mark.svg", () => {
  test("the file has one path", () => {
    expect(markFile.paths).toHaveLength(1);
    expect(markFile.paths[0].d).not.toBe("");
  });

  test("the path data is the same", () => {
    expect(MARK_PATH).toBe(markFile.paths[0].d);
  });

  test("the viewBox is the same", () => {
    expect(MARK_VIEWBOX).toBe(markFile.viewBox);
  });

  test("the rendered component draws exactly the file's path", () => {
    const rendered = readSvg(renderToStaticMarkup(createElement(UralMark)));

    expect(rendered.viewBox).toBe(markFile.viewBox);
    expect(rendered.paths.map((path) => path.d)).toEqual([markFile.paths[0].d]);
  });
});

describe("the logo as the page shows it (PLAN.md 2: the name is ural, in lowercase)", () => {
  test.each([
    ["wordmark", UralWordmark],
    ["mark", UralMark],
  ])("the %s is an image named ural that takes the text colour", (_name, Logo) => {
    const html = renderToStaticMarkup(createElement(Logo));

    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="ural"');
    expect(html).toContain('fill="currentColor"');
    // Drawn outlines only: no text element that a font could change.
    expect(html).not.toMatch(/<text\b|<title\b/);
  });

  test("a class name passes through, so the page can size it", () => {
    const html = renderToStaticMarkup(createElement(UralMark, { className: "h-10 w-auto" }));

    expect(html).toContain('class="h-10 w-auto"');
  });
});
