import type { ButtonHTMLAttributes, ReactNode } from "react";

/*
 * The two small controls used everywhere (PLAN.md section 6).
 *
 * Both are real buttons, keep the global visible focus ring, and carry the
 * `hit-44` utility: an invisible 44px touch target around a control that
 * looks smaller.
 */

type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** On: white pill with dark text. Off: dark pill with light text. */
  active?: boolean;
  icon?: ReactNode;
};

/** A pill. Use `aria-pressed` for toggles and `aria-expanded` for menus. */
export function Chip({ active = false, icon, className = "", children, ...props }: ChipProps) {
  return (
    <button
      type="button"
      {...props}
      className={`hit-44 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-40 ${
        active ? "bg-fg text-canvas" : "bg-raised text-fg hover:bg-line-strong"
      } ${className}`}
    >
      {icon}
      {children}
    </button>
  );
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Required: an icon alone says nothing to a screen reader. */
  label: string;
};

/** A round 40px button holding one icon. */
export function IconButton({ label, className = "", children, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`hit-44 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg transition-colors hover:bg-raised disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}
