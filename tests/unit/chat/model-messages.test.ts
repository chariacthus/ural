import { describe, expect, it } from "vitest";
import type { Attachment } from "@/lib/chat/contract";
import { attachmentInfo, buildModelMessages } from "@/lib/chat/model-messages";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const JPEG = "data:image/jpeg;base64,/9j/4AAQ";

const notes: Attachment = { kind: "text", name: "notes.txt", type: "text/plain", text: "buy milk" };
const photo: Attachment = { kind: "image", name: "photo.png", type: "image/png", dataUrl: PNG };
const scan: Attachment = { kind: "image", name: "scan.jpg", type: "image/jpeg", dataUrl: JPEG };

function userTurn(text: string, attachments: Attachment[]) {
  return buildModelMessages({ system: "You are ural.", history: [], text, attachments }).at(-1);
}

describe("buildModelMessages", () => {
  it("puts the system prompt first, then the history, then the new message", () => {
    const messages = buildModelMessages({
      system: "You are ural.",
      history: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello." },
      ],
      text: "How are you?",
      attachments: [],
    });

    expect(messages).toEqual([
      { role: "system", content: "You are ural." },
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello." },
      { role: "user", content: "How are you?" },
    ]);
  });

  it("sends the typed text exactly as typed", () => {
    expect(userTurn("    indented = True\n", [])).toEqual({
      role: "user",
      content: "    indented = True\n",
    });
  });

  it("appends each text file as a block that names the file", () => {
    const code: Attachment = { kind: "text", name: "a.py", type: "text/x-python", text: "print(1)" };

    expect(userTurn("Summarise these", [notes, code])).toEqual({
      role: "user",
      content:
        'Summarise these\n\n<file name="notes.txt">\nbuy milk\n</file>\n\n<file name="a.py">\nprint(1)\n</file>',
    });
  });

  it("sends only the file when nothing was typed", () => {
    expect(userTurn("  ", [notes])).toEqual({
      role: "user",
      content: '<file name="notes.txt">\nbuy milk\n</file>',
    });
  });

  it("keeps an odd file name from breaking out of its tag", () => {
    const odd: Attachment = { kind: "text", name: 'a">\n</file>', type: "", text: "x" };
    expect(userTurn("", [odd])?.content).toBe('<file name="a\\">\\n</file>">\nx\n</file>');
  });

  it("sends images as parts after the text, in the order they were attached", () => {
    expect(userTurn("What is this?", [photo, notes, scan])).toEqual({
      role: "user",
      content: [
        { type: "text", text: 'What is this?\n\n<file name="notes.txt">\nbuy milk\n</file>' },
        { type: "image_url", image_url: { url: PNG } },
        { type: "image_url", image_url: { url: JPEG } },
      ],
    });
  });

  it("sends no empty text part for a message that is only an image", () => {
    expect(userTurn("", [photo])).toEqual({
      role: "user",
      content: [{ type: "image_url", image_url: { url: PNG } }],
    });
  });
});

describe("attachmentInfo", () => {
  it("keeps names and types and nothing else", () => {
    expect(attachmentInfo([notes, photo])).toEqual([
      { name: "notes.txt", type: "text/plain" },
      { name: "photo.png", type: "image/png" },
    ]);
  });

  it("is null without attachments", () => {
    expect(attachmentInfo([])).toBeNull();
  });
});
