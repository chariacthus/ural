import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { EntryScreen } from "@/components/entry/entry-screen";

/*
 * The entry screen as the server first sends it (PLAN.md 2 and 7.1): the
 * mark, one input with the placeholder "key", an arrow button, and no words.
 * In that first markup the field is switched off; the browser switches it on
 * once the page's script runs. That, and what happens after typing, is the
 * browser tests' business.
 */

// The component asks for the router; outside a Next.js page there is none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

function render(lockedForSeconds: number): string {
  return renderToStaticMarkup(createElement(EntryScreen, { lockedForSeconds }));
}

/** The text a person would read: everything that is not inside a tag. */
function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}

/** The values of an attribute, wherever it occurs. */
function attributeValues(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "gi"))].map((match) => match[1]);
}

/** The one tag of that kind on the screen. */
function tag(html: string, name: string): string {
  const tags: string[] = html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? [];
  expect(tags).toHaveLength(1);
  return tags[0];
}

/** React writes the boolean attribute as disabled="". */
const isDisabled = (element: string) => element.includes(' disabled=""');

describe("the entry screen shows no words (PLAN.md 2, rule 2)", () => {
  test("it has no text at all", () => {
    expect(visibleText(render(0))).toBe("");
  });

  test('the only placeholder is the one word "key"', () => {
    expect(attributeValues(render(0), "placeholder")).toEqual(["key"]);
  });

  test("what a screen reader announces is ural, key and enter, in lowercase", () => {
    expect(attributeValues(render(0), "aria-label").sort()).toEqual(["enter", "key", "ural"]);
  });

  test("nothing hides words in a tooltip, an image description or a prefilled value", () => {
    const html = render(0);

    for (const name of ["title", "alt", "value", "aria-description", "aria-placeholder"]) {
      expect(attributeValues(html, name)).toEqual([]);
    }
  });

  test("a locked screen shows no words either", () => {
    const html = render(600);

    expect(visibleText(html)).toBe("");
    expect(attributeValues(html, "placeholder")).toEqual(["key"]);
    expect(attributeValues(html, "aria-label").sort()).toEqual(["enter", "key", "ural"]);
  });
});

describe("the entry screen's parts (PLAN.md 7.1)", () => {
  test("the ural mark, a single input, a single button, and nothing else to use", () => {
    const html = render(0);

    expect(html).toContain('role="img" aria-label="ural"');
    tag(html, "input");
    tag(html, "button");
    expect(html).not.toMatch(/<a\b|<select\b|<textarea\b|<img\b/);
  });

  test("the input hides what is typed and takes at most the 200 characters the API accepts", () => {
    const input = tag(render(0), "input");

    expect(input).toContain('type="password"');
    expect(input).toMatch(/maxlength="200"/i);
  });

  test("the input's text is 16 px, so a phone does not zoom in when it is tapped", () => {
    const classes = /class="([^"]*)"/.exec(tag(render(0), "input"))![1].split(/\s+/);

    // Tailwind's text-base is 1rem.
    expect(classes).toContain("text-base");
    expect(classes.filter((name) => /^text-(xs|sm|lg|xl|\[|[0-9])/.test(name))).toEqual([]);
  });

  test('the arrow button submits the form and is labelled "enter"', () => {
    const button = tag(render(0), "button");

    expect(button).toContain('type="submit"');
    expect(button).toContain('aria-label="enter"');
  });
});

describe("before the page's script runs, a key cannot leave the browser in an address", () => {
  test("the input and the button are switched off in the markup the server sends", () => {
    const html = render(0);

    expect(isDisabled(tag(html, "input"))).toBe(true);
    expect(isDisabled(tag(html, "button"))).toBe(true);
  });

  test("the form is a POST, so even a browser that sent it itself would not put the key in the address", () => {
    const form = tag(render(0), "form");

    expect(form).toMatch(/\smethod="post"/i);
    expect(form).not.toMatch(/\saction=/i);
  });
});

describe("the entry screen while entry is locked (PLAN.md 7.1)", () => {
  test("the input and the button are disabled", () => {
    const html = render(600);

    expect(isDisabled(tag(html, "input"))).toBe(true);
    expect(isDisabled(tag(html, "button"))).toBe(true);
  });

  test("a line drains over the time that is left", () => {
    const html = render(600);

    expect(attributeValues(html, "style").join(";")).toContain("animation-duration:600s");
  });

  test("the line starts as full as the share of the 15 minutes that is left", () => {
    const from = (html: string) => Number(/--drain-from:([0-9.]+)/.exec(html)?.[1]);

    expect(from(render(900))).toBe(1);
    expect(from(render(450))).toBeCloseTo(0.5);
    expect(from(render(90))).toBeCloseTo(0.1);
  });

  test("there is no line when entry is open", () => {
    expect(render(0)).not.toContain("animation-duration");
    expect(render(-5)).not.toContain("animation-duration");
    expect(render(0)).not.toContain("--drain-from");
  });
});
