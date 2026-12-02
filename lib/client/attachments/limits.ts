import {
  MAX_FILE_TEXT_CHARS,
  MAX_IMAGES,
  MAX_TEXT_FILES,
  type Attachment,
} from "@/lib/chat/contract";

/*
 * How much one message can carry, and the arithmetic for staying inside it.
 * No browser APIs here, so all of it is unit tested in Node.
 */

/**
 * The most the attachments may take in the request body, as JSON, in bytes.
 * Vercel refuses bodies over 4.5 MB with a 413 that never reaches our code.
 * Stopping at 4 MB leaves room for the message text (20,000 characters, at
 * worst 120 KB once escaped) and for doubt about whether Vercel's "MB" is
 * 1,000,000 or 1,048,576 bytes.
 */
export const MAX_ATTACHMENT_BYTES = 4_000_000;

/** The contract's limit on a file name. */
const MAX_NAME_CHARS = 200;

const encoder = new TextEncoder();

/**
 * The size of a value in the request body: bytes of its JSON as UTF-8.
 * Characters are not bytes: "æ" is two, "漢" is three, and a quote or a line
 * break doubles when JSON escapes it.
 */
export function jsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).length;
}

/** What can still be added to a message that already has these attachments. */
export type Room = {
  images: number;
  textFiles: number;
  /** Characters of file text, counted the way the contract counts them (UTF-16 units). */
  chars: number;
  /** Bytes the JSON of the next attachment may take. */
  bytes: number;
};

export function roomLeft(attachments: readonly Attachment[]): Room {
  let images = 0;
  let textFiles = 0;
  let chars = 0;
  for (const attachment of attachments) {
    if (attachment.kind === "image") {
      images += 1;
    } else {
      textFiles += 1;
      chars += attachment.text.length;
    }
  }
  return {
    images: Math.max(0, MAX_IMAGES - images),
    textFiles: Math.max(0, MAX_TEXT_FILES - textFiles),
    chars: Math.max(0, MAX_FILE_TEXT_CHARS - chars),
    // One byte is for the comma that joins the next attachment to the list.
    bytes: Math.max(0, MAX_ATTACHMENT_BYTES - jsonBytes(attachments) - 1),
  };
}

/** The first `max` characters, never ending on the first half of a surrogate pair (an emoji cut in two). */
function takeChars(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  const splitsPair = last >= 0xd800 && last <= 0xdbff;
  return text.slice(0, splitsPair ? max - 1 : max);
}

/**
 * Added to the end of text that was cut, so the model knows it has not seen
 * the whole file and does not treat the cut as the file's real ending.
 */
export const CUT_MARK = "\n\n[The rest of this file was cut.]";

/**
 * How far back from the limit a line break is still worth cutting at. Lines
 * of text and code are far shorter than this. Text with no break this close
 * (minified code, one endless line) is cut at the limit instead of losing
 * most of what would fit.
 */
const LINE_SEARCH_CHARS = 2_000;

export type CutText = { text: string; cut: boolean };

/**
 * Makes text fit in `maxChars`. Text that fits is returned as it is. Longer
 * text is cut after a complete line where possible and ends with CUT_MARK;
 * the result, mark included, is never longer than `maxChars`. Returns null
 * if not even one character of the file would fit next to the mark.
 */
export function cutToFit(text: string, maxChars: number): CutText | null {
  if (text.length <= maxChars) return { text, cut: false };

  const room = maxChars - CUT_MARK.length;
  if (room <= 0) return null;

  const head = takeChars(text, room);
  const lineEnd = head.lastIndexOf("\n");
  const lineIsNear = lineEnd >= Math.max(0, head.length - LINE_SEARCH_CHARS);
  const atLine = lineIsNear ? head.slice(0, lineEnd) : head;
  // A cut that would leave only blank lines keeps the partial line instead.
  const kept = (atLine.trim() ? atLine : head).trimEnd();
  if (!kept) return null;

  return { text: kept + CUT_MARK, cut: true };
}

/**
 * A file name the contract accepts: not empty, at most 200 characters. A
 * longer name is shortened in the middle so its extension stays readable.
 */
export function safeName(name: string): string {
  const clean = name.trim() || "file";
  if (clean.length <= MAX_NAME_CHARS) return clean;

  const dot = clean.lastIndexOf(".");
  const extension = dot > 0 && clean.length - dot <= 12 ? clean.slice(dot) : "";
  return takeChars(clean, MAX_NAME_CHARS - extension.length - 1) + "…" + extension;
}
