import type { Page } from "@playwright/test";

/*
 * Measurements for phone-sized screens (PLAN.md section 6): "44 px touch
 * targets on phones", and nothing wider than the screen.
 */

/** Everything a finger can use. */
const INTERACTIVE =
  'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="switch"], [tabindex]:not([tabindex="-1"])';

/**
 * The interactive elements on screen whose touch target is smaller than
 * 44 by 44 px, described well enough to find them. Empty means all is well.
 */
export function smallTouchTargets(page: Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const small: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue; // not shown
      if (getComputedStyle(element).visibility === "hidden") continue;
      // A link inside a sentence is as tall as its line of text, and may be:
      // the accessibility guidelines exempt it (WCAG 2.5.8, "inline").
      const sentence = element.parentElement?.innerText.trim() ?? "";
      if (
        element.tagName === "A" &&
        getComputedStyle(element).display === "inline" &&
        sentence.length > element.innerText.trim().length
      ) {
        continue;
      }
      // A small control may carry an invisible, larger area that takes the
      // touch (the `hit-44` class in app/globals.css): that area counts.
      let { width, height } = box;
      const area = getComputedStyle(element, "::after");
      if (area.content !== "none" && area.position === "absolute") {
        width = Math.max(width, parseFloat(area.width) || 0);
        height = Math.max(height, parseFloat(area.height) || 0);
      }
      // Half a pixel of slack for rounding.
      if (width >= 43.5 && height >= 43.5) continue;
      const name =
        element.getAttribute("aria-label") ||
        element.innerText?.trim() ||
        element.getAttribute("placeholder") ||
        "";
      small.push(
        `${element.tagName.toLowerCase()} "${name}" is ${Math.round(box.width)} by ${Math.round(box.height)}`,
      );
    }
    return small;
  }, INTERACTIVE);
}

/** How many interactive elements are on screen (so a check cannot pass on an empty page). */
export function touchTargetCount(page: Page): Promise<number> {
  return page.evaluate(
    (selector) =>
      [...document.querySelectorAll(selector)].filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      }).length,
    INTERACTIVE,
  );
}

/**
 * What sticks out sideways: the page itself if it can be scrolled
 * horizontally, and every element that reaches past the screen's edges.
 * Empty means nothing overflows.
 */
export function horizontalOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > width) {
      out.push(`the page is ${document.documentElement.scrollWidth} px wide on a ${width} px screen`);
    }
    for (const element of document.querySelectorAll<HTMLElement>("body *")) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.left < -0.5 || box.right > width + 0.5) {
        const label = element.innerText?.trim().slice(0, 30) ?? "";
        out.push(
          `${element.tagName.toLowerCase()} "${label}" spans ${Math.round(box.left)} to ${Math.round(box.right)}`,
        );
      }
    }
    return out;
  });
}
