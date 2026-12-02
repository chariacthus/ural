/*
 * Text handling for chat search: turning what a person typed into a pattern
 * the database matches literally, and cutting a short snippet around a match.
 */

/** About how long a snippet is, and how much of it comes before the match. */
export const SNIPPET_CHARS = 120;
const SNIPPET_LEAD = 40;

/**
 * A message can be very long, so the database hands over only an excerpt of
 * it: this many characters, starting at most this many before the match.
 * Both are larger than a snippet needs, which is how `snippetAround` can tell
 * that the message goes on beyond the snippet.
 */
export const EXCERPT_CHARS = 3 * SNIPPET_CHARS;
export const EXCERPT_LEAD = 2 * SNIPPET_LEAD;

/**
 * An ILIKE pattern that matches text containing `query` as it is written.
 * `%` and `_` are wildcards in a pattern and `\` is the escape character, so
 * all three are escaped.
 */
export function containsPattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * A snippet of `text` around the first place `query` appears in it (ignoring
 * case), on one line. An ellipsis marks each side where text was left out. If
 * the query cannot be found, the snippet is the start of the text.
 */
export function snippetAround(text: string, query: string): string {
  const match = Math.max(0, text.toLowerCase().indexOf(query.toLowerCase()));
  const start = Math.max(0, match - SNIPPET_LEAD);
  const end = Math.min(text.length, start + SNIPPET_CHARS);

  const piece = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${piece}${end < text.length ? "…" : ""}`;
}
