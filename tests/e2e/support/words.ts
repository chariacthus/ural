import type { Page } from "@playwright/test";

/**
 * Everything a page says: its title, its text, and the labels a screen reader
 * or a tooltip would give. One string, for checks on wording.
 */
export function everythingSaid(page: Page): Promise<string> {
  return page.evaluate(() => {
    const spoken = ["aria-label", "title", "alt", "placeholder"];
    const labels = [...document.querySelectorAll(spoken.map((name) => `[${name}]`).join(", "))]
      .flatMap((element) => spoken.map((name) => element.getAttribute(name)))
      .filter((label): label is string => !!label);
    return [document.title, document.body.innerText, ...labels].join("\n");
  });
}
