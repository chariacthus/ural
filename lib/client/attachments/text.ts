import { MAX_FILE_TEXT_CHARS } from "@/lib/chat/contract";

/*
 * Reading a text or code file. The content decides whether a file is text,
 * not its name or `file.type`: anything can be dropped on the composer, and
 * a file that is not text must be refused rather than sent as garbage.
 *
 * `file.text()` is not used because it always decodes as UTF-8, which turns
 * the æ, ø and å of an older Windows file into replacement characters.
 */

export type TextRead =
  | {
      ok: true;
      text: string;
      /** False if the file is longer than what was read. */
      complete: boolean;
    }
  | { ok: false; reason: "binary" | "empty" };

/**
 * Only this much of a file is loaded into memory, so a 2 GB log file costs no
 * more than a small one. It is more than enough to fill a message: UTF-8
 * takes at most 3 bytes for each character the limit counts.
 */
const MAX_READ_BYTES = 4 * MAX_FILE_TEXT_CHARS;

/** How much of the start is inspected, as git does when it decides whether a file is binary. */
const SNIFF_LENGTH = 8_000;

/** More than this share of control characters in the start of a file means it is not text. */
const MAX_CONTROL_SHARE = 0.01;

/** C0 controls except tab, line feed, form feed, carriage return and escape, plus DEL and the C1 controls. */
const CONTROL = /[\u0000-\u0008\u000b\u000e-\u001a\u001c-\u001f\u007f-\u009f]/g;

type Decoded = { ok: true; text: string } | { ok: false; reason: "binary" };

/**
 * Bytes to text, or "binary" if they are not text. Handles UTF-8 with or
 * without a byte order mark, UTF-16 with one, and falls back to Windows-1252
 * for older 8-bit files. `complete` is false when `bytes` is only the start
 * of a file, which may then end in the middle of a character.
 */
export function decodeText(bytes: Uint8Array, complete = true): Decoded {
  let encoding = "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = "utf-16le";
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = "utf-16be";
  // UTF-16 without a mark also lands here: plain letters carry a zero byte each.
  else if (bytes.subarray(0, SNIFF_LENGTH).includes(0)) return { ok: false, reason: "binary" };

  let text: string;
  try {
    // "fatal" makes invalid bytes an error instead of silently replacing them;
    // "stream" keeps a character that was cut off at the end from being one.
    // The decoder removes the byte order mark itself.
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: !complete });
  } catch {
    if (encoding !== "utf-8") return { ok: false, reason: "binary" };
    // Not UTF-8, so most likely an older 8-bit file. This decoder accepts any byte.
    text = new TextDecoder("windows-1252").decode(bytes);
  }

  const sample = text.slice(0, SNIFF_LENGTH);
  const controls = sample.match(CONTROL)?.length ?? 0;
  if (controls > sample.length * MAX_CONTROL_SHARE) return { ok: false, reason: "binary" };

  return { ok: true, text: text.replace(/\r\n?/g, "\n") };
}

/** Reads the start of a file as text. The caller cuts it to what the message can still carry. */
export async function readTextFile(file: Blob): Promise<TextRead> {
  const complete = file.size <= MAX_READ_BYTES;
  const bytes = new Uint8Array(await file.slice(0, MAX_READ_BYTES).arrayBuffer());

  const decoded = decodeText(bytes, complete);
  if (!decoded.ok) return decoded;
  if (!decoded.text.trim()) return { ok: false, reason: "empty" };
  return { ok: true, text: decoded.text, complete };
}
