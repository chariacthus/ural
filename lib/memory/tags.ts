/*
 * Memory tags in a streamed answer (PLAN.md section 8.6).
 *
 * ural ends a reply with <memory>short fact</memory> when the person shares
 * something lasting, and with <forget>that fact</forget> when asked to forget
 * something. These tags must never be seen. Because the answer arrives in
 * small pieces and a tag can be split anywhere, text that might be the start
 * of a tag is held back until it is clear what it is.
 */

/*
 * <search>a query</search> is the third tag (PLAN.md section 8.3): with it
 * ural asks for the web to be searched before it answers. It is never shown
 * either.
 */
const TAGS = ["memory", "forget", "search"] as const;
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
  /** The web search this reply asked for, or null. Known as soon as its tag has closed. */
  search: () => string | null;
};

function tidy(facts: string[]): string[] {
  return facts
    .map((fact) => fact.replace(/\s+/g, " ").trim().slice(0, MAX_FACT_CHARS))
    .filter(Boolean)
    .slice(0, MAX_PER_REPLY);
}

export type TagStripperOptions = {
  /**
   * The reply ends at a request to search: nothing that follows the closed
   * <search> tag is shown. For the round in which ural may ask for a search.
   */
  endAtSearch?: boolean;
};

export function createTagStripper(options: TagStripperOptions = {}): TagStripper {
  let held = ""; // not shown yet: either inside a tag, or possibly the start of one
  let ended = false; // a search was asked for and the reply ends there
  let inside: Tag | null = null;
  // Whitespace waits here until more visible text follows, so an answer never
  // ends in the blank lines that stood before its tags.
  let space = "";
  const found: Record<Tag, string[]> = { memory: [], forget: [], search: [] };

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
        if (inside === "search" && options.endAtSearch) {
          inside = null;
          held = "";
          space = "";
          ended = true;
          return out;
        }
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
      if (ended) return "";
      held += chunk;
      return drain();
    },
    flush() {
      // An unclosed tag at the very end is dropped. A half-written "<mem" was text.
      // An unclosed search is still a search: the reply simply stopped after the query.
      if (inside === "search") found.search.push(held);
      const rest = inside ? "" : show(held);
      held = "";
      inside = null;
      space = "";
      return rest;
    },
    memories: () => tidy(found.memory),
    forgets: () => tidy(found.forget),
    search: () => tidy(found.search)[0] ?? null,
  };
}
