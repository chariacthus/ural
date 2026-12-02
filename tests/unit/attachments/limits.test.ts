import { describe, expect, test } from "vitest";
import {
  MAX_FILE_TEXT_CHARS,
  MAX_IMAGES,
  MAX_TEXT_FILES,
  type Attachment,
} from "@/lib/chat/contract";
import {
  CUT_MARK,
  cutToFit,
  jsonBytes,
  MAX_ATTACHMENT_BYTES,
  roomLeft,
  safeName,
} from "@/lib/client/attachments/limits";

/* How much one message can carry (PLAN.md section 8.4): the arithmetic, without a browser. */

const image = (dataUrl = "data:image/jpeg;base64,AAAA"): Attachment => ({
  kind: "image",
  name: "photo.jpg",
  type: "image/jpeg",
  dataUrl,
});
const file = (text: string): Attachment => ({ kind: "text", name: "notes.txt", type: "text/plain", text });

describe("jsonBytes: the size a value takes in the request", () => {
  test("counts bytes, not characters", () => {
    expect(jsonBytes("abc")).toBe(5); // with the two quotes
    expect(jsonBytes("æ")).toBe(4);
    expect(jsonBytes("漢")).toBe(5);
  });

  test("counts what JSON adds when it escapes a quote or a line break", () => {
    expect(jsonBytes('"')).toBe(4);
    expect(jsonBytes("\n")).toBe(4);
  });
});

describe("roomLeft: what can still be added to a message", () => {
  test("an empty message has room for everything", () => {
    expect(roomLeft([])).toEqual({
      images: MAX_IMAGES,
      textFiles: MAX_TEXT_FILES,
      chars: MAX_FILE_TEXT_CHARS,
      bytes: MAX_ATTACHMENT_BYTES - jsonBytes([]) - 1,
    });
  });

  test("images and text files are counted separately", () => {
    const room = roomLeft([image(), image(), file("hello")]);
    expect(room.images).toBe(MAX_IMAGES - 2);
    expect(room.textFiles).toBe(MAX_TEXT_FILES - 1);
    expect(room.chars).toBe(MAX_FILE_TEXT_CHARS - 5);
  });

  test("never goes below zero", () => {
    const full = Array.from({ length: MAX_IMAGES + 2 }, () => image());
    expect(roomLeft(full).images).toBe(0);
    expect(roomLeft([file("x".repeat(MAX_FILE_TEXT_CHARS + 10))]).chars).toBe(0);
  });

  test("the bytes left shrink by the size of what is attached", () => {
    const before = roomLeft([]).bytes;
    const attached = [image("data:image/jpeg;base64," + "A".repeat(1000))];
    expect(before - roomLeft(attached).bytes).toBe(jsonBytes(attached) - jsonBytes([]));
  });
});

describe("cutToFit: making a long file fit", () => {
  test("text that fits is returned unchanged", () => {
    expect(cutToFit("short", 100)).toEqual({ text: "short", cut: false });
    expect(cutToFit("exact", 5)).toEqual({ text: "exact", cut: false });
  });

  test("longer text is cut, marked, and never longer than the limit", () => {
    const long = Array.from({ length: 500 }, (_, index) => `line ${index}`).join("\n");
    const result = cutToFit(long, 400);
    expect(result?.cut).toBe(true);
    expect(result?.text.endsWith(CUT_MARK)).toBe(true);
    expect(result!.text.length).toBeLessThanOrEqual(400);
  });

  test("the cut falls after a complete line when one is near", () => {
    const long = Array.from({ length: 500 }, (_, index) => `line ${index}`).join("\n");
    const kept = cutToFit(long, 400)!.text.slice(0, -CUT_MARK.length);
    expect(long.startsWith(kept)).toBe(true);
    expect(long[kept.length]).toBe("\n");
  });

  test("text without line breaks is cut at the limit instead of losing most of it", () => {
    const result = cutToFit("x".repeat(10_000), 5_000);
    expect(result!.text.length).toBe(5_000);
  });

  test("an emoji is never cut in half", () => {
    const text = "a".repeat(10) + "😀".repeat(50);
    for (let limit = CUT_MARK.length + 11; limit < CUT_MARK.length + 20; limit++) {
      const kept = cutToFit(text, limit)!.text.slice(0, -CUT_MARK.length);
      const last = kept.charCodeAt(kept.length - 1);
      expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
    }
  });

  test("returns null when not even one character would fit next to the mark", () => {
    const long = "x".repeat(CUT_MARK.length * 3);
    expect(cutToFit(long, CUT_MARK.length)).toBeNull();
    expect(cutToFit(long, 3)).toBeNull();
  });
});

describe("safeName: a file name the server accepts", () => {
  test("ordinary names are kept", () => {
    expect(safeName("report.pdf")).toBe("report.pdf");
  });

  test("an empty name becomes a plain one", () => {
    expect(safeName("")).toBe("file");
    expect(safeName("   ")).toBe("file");
  });

  test("a very long name is shortened to 200 characters and keeps its extension", () => {
    const name = safeName("a".repeat(400) + ".pdf");
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.endsWith(".pdf")).toBe(true);
  });
});
