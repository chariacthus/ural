/*
 * Memory tags in a streamed answer (PLAN.md section 8.6).
 *
 * ural ends a reply with <memory>short fact</memory> when the person shares
 * something lasting, and with <forget>that fact</forget> when asked to forget
 * something. These tags must never be seen. Because the answer arrives in
 * small pieces and a tag can be split anywhere, text that might be the start
 * of a tag is held back until it is clear what it is.
 */

const TAGS = ["memory", "forget"] as const;
type Tag = (typeof TAGS)[number];

/** The plan allows at most two memories per reply. */
const MAX_PER_REPLY = 2;
const MAX_FACT_CHARS = 200;

/**
 * A real tag holds one short fact. If this much text follows an opening tag
 * without a closing one, the model has made a mistake: the text is shown
 * rather than swallowed.
 */
const MAX_HELD_CHARS = 400;

export type TagStripper = {
  /** Takes the next piece of the answer and returns the text that can be shown now. */
  push: (chunk: string) => string;
  /** Call once at the end: returns any held-back text that turned out not to be a tag. */
  flush: () => string;
  /** The facts to remember from this reply (at most two). */
  memories: () => string[];
  /** The facts the person asked to forget (at most two). */
  forgets: () => string[];
};

function tidy(facts: string[]): string[] {
  return facts
    .map((fact) => fact.replace(/\s+/g, " ").trim().slice(0, MAX_FACT_CHARS))
    .filter(Boolean)
    .slice(0, MAX_PER_REPLY);
}

export function createTagStripper(): TagStripper {
  let held = ""; // not shown yet: either inside a tag, or possibly the start of one
  let inside: Tag | null = null;
  // Whitespace waits here until more visible text follows, so an answer never
  // ends in the blank lines that stood before its tags.
  let space = "";
  const found: Record<Tag, string[]> = { memory: [], forget: [] };

  function show(text: string): string {
    if (!text) return "";
    const trimmed = text.replace(/\s+$/, "");
    if (!trimmed) {
      space += text;
      return "";
    }
    const shown = space + trimmed;
    space = text.slice(trimmed.length);
    return shown;
  }

  function drain(): string {
    let out = "";
    for (;;) {
      if (inside) {
        const close = `</${inside}>`;
        const end = held.toLowerCase().indexOf(close);
        if (end === -1) {
          if (held.length <= MAX_HELD_CHARS) return out; // wait for the closing tag
          // Not a real tag after all: show what it held.
          inside = null;
          continue;
        }
        found[inside].push(held.slice(0, end));
        held = held.slice(end + close.length);
        inside = null;
        continue;
      }

      const open = held.indexOf("<");
      if (open === -1) {
        out += show(held);
        held = "";
        return out;
      }
      out += show(held.slice(0, open));
      held = held.slice(open);

      const lower = held.toLowerCase();
      const tag = TAGS.find((name) => lower.startsWith(`<${name}>`));
      if (tag) {
        inside = tag;
        held = held.slice(tag.length + 2);
        continue;
      }
      // Could still become a tag once more text arrives: keep holding.
      if (TAGS.some((name) => `<${name}>`.startsWith(lower))) return out;
      // An ordinary "<": show it and carry on after it.
      out += show("<");
      held = held.slice(1);
    }
  }

  return {
    push(chunk) {
      held += chunk;
      return drain();
    },
    flush() {
      // An unclosed tag at the very end is dropped. A half-written "<mem" was text.
      const rest = inside ? "" : show(held);
      held = "";
      inside = null;
      space = "";
      return rest;
    },
    memories: () => tidy(found.memory),
    forgets: () => tidy(found.forget),
  };
}
