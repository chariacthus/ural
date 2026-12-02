"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";

/*
 * A small menu that opens from a button: the model list, a chat's rename and
 * delete actions, search results. It closes on Escape (focus goes back to the
 * button), on a click outside, and when focus leaves it.
 */

type TriggerProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "id" | "onClick" | "aria-expanded" | "aria-haspopup" | "aria-controls"
>;

type Props = {
  /** Renders the button. Spread `props` onto it. */
  trigger: (props: TriggerProps, open: boolean) => ReactNode;
  /** Renders the panel's contents. Call `close` after an action. */
  children: (close: () => void) => ReactNode;
  /** Which edge of the button the panel lines up with. */
  align?: "start" | "end";
  /** Whether the panel opens below or above the button. */
  side?: "bottom" | "top";
  /** Accessible name of the panel. */
  label: string;
  /** "menu" for a list of actions or choices, "dialog" for anything else. */
  role?: "menu" | "dialog";
  className?: string;
  panelClassName?: string;
};

export function Popover({
  trigger,
  children,
  align = "start",
  side = "bottom",
  label,
  role = "menu",
  className = "",
  panelClassName = "",
}: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const triggerId = `${id}-trigger`;

  // Closing by choice (Escape, or after an action) gives focus back to the button.
  const close = useCallback(() => {
    setOpen(false);
    document.getElementById(triggerId)?.focus();
  }, [triggerId]);

  useEffect(() => {
    if (!open) return;

    // Move focus into the panel so the keyboard can reach it at once.
    const first = panel.current?.querySelector<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    first?.focus();

    function onPointerDown(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    }
    function onFocusIn(event: FocusEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open, close]);

  return (
    <div ref={root} className={`relative ${className}`}>
      {trigger(
        {
          onClick: () => setOpen((value) => !value),
          "aria-expanded": open,
          "aria-haspopup": role,
          "aria-controls": open ? id : undefined,
          id: triggerId,
        },
        open,
      )}
      {open && (
        <div
          ref={panel}
          id={id}
          role={role}
          aria-label={label}
          className={`absolute z-50 min-w-48 rounded-xl border border-line-strong bg-surface p-1 shadow-2xl shadow-black/60 ${
            align === "end" ? "right-0" : "left-0"
          } ${side === "top" ? "bottom-full mb-2" : "top-full mt-2"} ${panelClassName}`}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

type MenuItemProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: ReactNode;
  /** Marks the current choice in a list of choices. */
  selected?: boolean;
  danger?: boolean;
};

/** One row in a Popover with role "menu". */
export function MenuItem({
  icon,
  selected,
  danger,
  className = "",
  children,
  ...props
}: MenuItemProps) {
  return (
    <button
      type="button"
      role={selected === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={selected}
      {...props}
      className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-raised disabled:opacity-40 pointer-coarse:min-h-11 ${
        danger ? "text-danger" : "text-fg"
      } ${selected ? "bg-raised" : ""} ${className}`}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}
