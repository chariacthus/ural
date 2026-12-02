import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import ErrorScreen from "@/app/error";
import GlobalError from "@/app/global-error";
import NotFound from "@/app/not-found";
import { QuietButton, QuietScreen } from "@/components/entry/quiet-screen";

/*
 * The screens for what can go wrong before someone is inside: an address
 * that does not exist (app/not-found.tsx) and the site failing
 * (app/error.tsx, app/global-error.tsx). They can appear where the entry
 * screen would be, so PLAN.md's hard rule 2 holds for them too: no words,
 * only the mark, and on the error screens one arrow to try again.
 */

const noop = () => {};

const SCREENS = [
  { name: "app/not-found.tsx", html: () => renderToStaticMarkup(createElement(NotFound)), arrow: false },
  {
    name: "app/error.tsx",
    html: () => renderToStaticMarkup(createElement(ErrorScreen, { error: new Error("secret detail"), retry: noop })),
    arrow: true,
  },
  {
    name: "app/global-error.tsx",
    html: () => renderToStaticMarkup(createElement(GlobalError, { error: new Error("secret detail"), retry: noop })),
    arrow: true,
  },
];

/** The text a person would read: everything that is not inside a tag. The tab's title is judged apart. */
function visibleText(html: string): string {
  return html
    .replace(/<title>[^<]*<\/title>/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

function attributeValues(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "gi"))].map((match) => match[1]);
}

/** The labels of elements that are not hidden from a screen reader. */
function announcedLabels(html: string): string[] {
  return (html.match(/<[a-z][^>]*>/g) ?? [])
    .filter((tag) => !tag.includes('aria-hidden="true"'))
    .flatMap((tag) => attributeValues(tag, "aria-label"));
}

function tags(html: string, name: string): string[] {
  return html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? [];
}

describe.each(SCREENS)("$name shows no words (PLAN.md 2, rule 2)", ({ html, arrow }) => {
  test("it has no text at all, and says nothing about what went wrong", () => {
    expect(visibleText(html())).toBe("");
    expect(html()).not.toContain("secret detail");
  });

  test("what a screen reader announces is ural, and enter where there is an arrow", () => {
    expect(announcedLabels(html()).sort()).toEqual(arrow ? ["enter", "ural"] : ["ural"]);
    // And nothing anywhere is labelled with any other word.
    expect([...new Set(attributeValues(html(), "aria-label"))].sort()).toEqual(
      arrow ? ["enter", "ural"] : ["ural"],
    );
  });

  test("nothing hides words in a tooltip, a placeholder or an image description", () => {
    for (const name of ["title", "alt", "placeholder", "value", "aria-description"]) {
      expect(attributeValues(html(), name)).toEqual([]);
    }
    expect(html()).not.toMatch(/<svg[^>]*>\s*<(title|desc)\b/);
  });

  test("the mark is the one link, and it leads back to the start", () => {
    const links = tags(html(), "a");

    expect(links).toHaveLength(1);
    expect(links[0]).toContain('href="/"');
    expect(links[0]).toContain('aria-label="ural"');
    // The drawing inside is not announced a second time.
    expect(html()).toMatch(/<a\b[^>]*>\s*<svg[^>]*aria-hidden="true"/);
  });

  test(arrow ? "there is one control beneath it: a round arrow button" : "there is no other control", () => {
    const buttons = tags(html(), "button");

    expect(buttons).toHaveLength(arrow ? 1 : 0);
    if (arrow) {
      expect(buttons[0]).toContain('type="button"');
      expect(buttons[0]).toContain('aria-label="enter"');
      expect(buttons[0]).toContain("rounded-full");
    }
    expect(html()).not.toMatch(/<input\b|<select\b|<textarea\b|<form\b|<img\b/);
  });
});

describe("the error screens' arrow tries again", () => {
  /** Every element in a tree of React elements that have not been rendered yet. */
  function elements(node: ReactNode): ReactElement<{ children?: ReactNode; onClick?: unknown }>[] {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!isValidElement<{ children?: ReactNode; onClick?: unknown }>(node)) return [];
    return [node, ...elements(node.props.children)];
  }

  test.each([
    ["app/error.tsx", ErrorScreen],
    ["app/global-error.tsx", GlobalError],
  ])("%s hands the button what Next.js gave it to retry with", (_name, Screen) => {
    const retry = () => {};

    const buttons = elements(Screen({ error: new Error("x"), retry })).filter(
      (element) => element.type === QuietButton,
    );

    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.onClick).toBe(retry);
  });

  test("pressing the button calls it", () => {
    let pressed = 0;
    const button = QuietButton({ onClick: () => (pressed += 1) });

    (button.props as { onClick: () => void }).onClick();

    expect(pressed).toBe(1);
  });
});

describe("the last resort, app/global-error.tsx, brings its own page", () => {
  const html = () => renderToStaticMarkup(createElement(GlobalError, { error: new Error("x"), retry: noop }));

  test('with the tab title "ural" and nothing else in it', () => {
    expect(html().match(/<title>[^<]*<\/title>/g)).toEqual(["<title>ural</title>"]);
  });

  test("with html and body of its own, in English", () => {
    expect(html()).toMatch(/^<html lang="en"/);
    expect(tags(html(), "body")).toHaveLength(1);
  });
});

test("QuietScreen alone is the mark and nothing else", () => {
  const html = renderToStaticMarkup(createElement(QuietScreen));

  expect(visibleText(html)).toBe("");
  expect(tags(html, "a")).toHaveLength(1);
  expect(tags(html, "button")).toHaveLength(0);
});
