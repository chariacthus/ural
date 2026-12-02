import { describe, expect, test } from "vitest";
import { buildRidges, type Frame } from "@/components/intro/ridges";
import { AT, REDUCED, SWEEP_AT, SWEEP_SECONDS } from "@/components/intro/timing";

/*
 * The intro's mountains (PLAN.md section 7.3). The far ridge turns into the
 * wordmark, with its highest peak landing on the summit of the "l", so the
 * shape has to hold on every screen size.
 */

const SCREENS: [string, Frame][] = [
  ["a laptop", { width: 1440, height: 900, horizon: 558, peakX: 990, peakY: 258 }],
  ["a phone", { width: 390, height: 844, horizon: 523, peakX: 311, peakY: 358 }],
  ["a phone on its side", { width: 844, height: 390, horizon: 242, peakX: 600, peakY: 60 }],
  ["a very wide screen", { width: 2560, height: 1080, horizon: 670, peakX: 1560, peakY: 370 }],
];

describe.each(SCREENS)("the ridges on %s", (_name, frame) => {
  const [far, second, third, nearest] = buildRidges(frame);
  const xs = Array.from({ length: frame.width + 201 }, (_, index) => index - 100);

  test("there are four of them", () => {
    expect(buildRidges(frame)).toHaveLength(4);
  });

  test("the far ridge reaches exactly the summit of the l", () => {
    expect(far(frame.peakX)).toBeCloseTo(frame.peakY, 6);
  });

  test("the summit is the one highest point of the far ridge", () => {
    for (const x of xs) {
      if (Math.abs(x - frame.peakX) < 1) continue;
      expect(far(x)).toBeGreaterThan(frame.peakY);
    }
  });

  test("the far ridge stays above the horizon", () => {
    for (const x of xs) expect(far(x)).toBeLessThan(frame.horizon);
  });

  test("each nearer ridge stays below the one behind it, so the far ridgeline is never hidden", () => {
    for (const x of xs) {
      expect(second(x)).toBeGreaterThan(far(x));
      expect(third(x)).toBeGreaterThan(second(x));
      expect(nearest(x)).toBeGreaterThan(third(x));
    }
  });

  test("the picture is the same every time", () => {
    const again = buildRidges(frame);
    for (const x of [0, 17.5, frame.width / 2, frame.width]) expect(again[0](x)).toBe(far(x));
  });
});

describe("the intro's timing follows the plan's table", () => {
  test("the rows start where the plan says", () => {
    expect(AT).toEqual({
      dots: 0,
      horizon: 0.6,
      ridges: 1.6,
      dawn: 3.4,
      morph: 4.6,
      hold: 6.0,
      fly: 6.8,
      end: 7.8,
    });
  });

  test("the light sweep ends exactly when the hold begins", () => {
    expect(SWEEP_AT + SWEEP_SECONDS).toBeCloseTo(AT.hold, 6);
    expect(SWEEP_AT).toBeGreaterThan(AT.morph);
  });

  test("the reduced-motion version lasts a second and a half", () => {
    expect(REDUCED.end).toBe(1.5);
    expect(REDUCED.line + REDUCED.lineSeconds).toBeLessThanOrEqual(REDUCED.app);
    expect(REDUCED.wordmark + REDUCED.wordmarkSeconds).toBeLessThanOrEqual(REDUCED.app);
  });
});
