import type { ElementHandle, Locator, Page } from "@playwright/test";

/*
 * Looking at what is really painted. A computed style says what an element
 * asks for; only a screenshot says what a person sees.
 */

export type Point = { x: number; y: number };

/** The colours at some points of the viewport (CSS px), as "rgb(r, g, b)". */
export async function paintedColours(page: Page, points: Point[]): Promise<string[]> {
  const shot = await page.screenshot({ scale: "css" });

  // Decoded in a blank page of its own, so nothing the app does can interfere.
  const reader = await page.context().newPage();
  try {
    return await reader.evaluate(
      async ({ png, points }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return points.map(({ x, y }) => {
          const [r, g, b] = context.getImageData(Math.round(x), Math.round(y), 1, 1).data;
          return `rgb(${r}, ${g}, ${b})`;
        });
      },
      { png: shot.toString("base64"), points },
    );
  } finally {
    await reader.close();
    await page.bringToFront();
  }
}

/**
 * A picture of an element and a little of what surrounds it, so that a focus
 * ring drawn outside the element is in the picture too. Two pictures that
 * differ mean the element looks different.
 */
export async function picture(page: Page, target: Locator | ElementHandle): Promise<Buffer> {
  const box = (await target.boundingBox())!;
  const margin = 6;
  return page.screenshot({
    scale: "css",
    // Fades are skipped to their end, so the picture is of the settled look.
    animations: "disabled",
    clip: {
      x: Math.max(0, box.x - margin),
      y: Math.max(0, box.y - margin),
      width: box.width + 2 * margin,
      height: box.height + 2 * margin,
    },
  });
}
