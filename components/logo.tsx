import type { SVGProps } from "react";

/*
 * The ural logo, inlined so it can take `currentColor` and be animated.
 * The source of truth is /logo/ural-wordmark.svg and /logo/ural-mark.svg:
 * if those files change, copy the path data here.
 */

export const WORDMARK_VIEWBOX = "-6 -14 330.2 171.2";

export const WORDMARK_PATHS = {
  u: "M0 50H13V105.2A33 33 0 0 0 79 105.2V50H92V150H79V137.25A46 46 0 0 1 0 105.2Z",
  r: "M118 150V50H131V58.57A36.5 36.5 0 0 1 154.5 50H162.5V63H154.5A23.5 23.5 0 0 0 131 86.5V150Z",
  a: "M279.2 50V150H266.2V134.09A51.2 51.2 0 1 1 266.2 65.91V50ZM189.8 100A38.2 38.2 0 1 0 266.2 100A38.2 38.2 0 1 0 189.8 100Z",
  l: "M305.2 18L318.2 -8V150H305.2Z",
} as const;

export const WORDMARK_LETTERS = ["u", "r", "a", "l"] as const;

export const MARK_VIEWBOX = "-6 -14 104 171.2";

export const MARK_PATH =
  "M0 50H13V105.2A33 33 0 0 0 79 105.2V18L92 -8V150H79V137.25A46 46 0 0 1 0 105.2Z";

type LogoProps = Omit<SVGProps<SVGSVGElement>, "viewBox" | "children">;

/** The full "ural" wordmark. Size it with a height class; width follows. */
export function UralWordmark(props: LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={WORDMARK_VIEWBOX}
      role="img"
      aria-label="ural"
      {...props}
    >
      <g fill="currentColor" fillRule="evenodd">
        {WORDMARK_LETTERS.map((letter) => (
          <path key={letter} data-letter={letter} d={WORDMARK_PATHS[letter]} />
        ))}
      </g>
    </svg>
  );
}

/** The summit mark: a "u" whose right side rises into the slanted peak. */
export function UralMark(props: LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={MARK_VIEWBOX}
      role="img"
      aria-label="ural"
      {...props}
    >
      <path fill="currentColor" d={MARK_PATH} />
    </svg>
  );
}
