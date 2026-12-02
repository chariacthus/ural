import type { ContentPart, ModelMessage } from "@/lib/openrouter";
import type { Attachment, AttachmentInfo } from "./contract";
import type { HistoryTurn } from "./store";

/*
 * What the model is given for one request: the system prompt, the earlier
 * turns, and the new message with its files.
 *
 * File text and images exist only here, on their way to the model. What is
 * kept of them afterwards is `attachmentInfo`: names and types.
 */

type TextFile = Extract<Attachment, { kind: "text" }>;

/**
 * A file's text as the model sees it: fenced by tags that carry the file's
 * name, so the model can tell the file from what the person typed. The name
 * is quoted as JSON because it is free text and may hold quotes or newlines.
 */
function fileBlock(file: TextFile): string {
  return `<file name=${JSON.stringify(file.name)}>\n${file.text}\n</file>`;
}

/** The new message: the typed text, then each text file, then the images. */
function userMessage(text: string, attachments: Attachment[]): ModelMessage {
  const files = attachments.filter((attachment) => attachment.kind === "text");
  const images = attachments.filter((attachment) => attachment.kind === "image");

  const written = [text, ...files.map(fileBlock)].filter((part) => part.trim()).join("\n\n");
  if (images.length === 0) return { role: "user", content: written };

  const parts: ContentPart[] = images.map((image) => ({
    type: "image_url",
    image_url: { url: image.dataUrl },
  }));
  // A message can be images and nothing else; providers refuse an empty text part.
  if (written) parts.unshift({ type: "text", text: written });
  return { role: "user", content: parts };
}

export type ModelMessagesInput = {
  system: string;
  /**
   * Added to the system prompt for this message: web results already
   * formatted, or how to ask for a search. Empty for neither.
   */
  web?: string;
  /** Earlier turns of the chat, oldest first. */
  history: HistoryTurn[];
  /** What the person typed. */
  text: string;
  attachments: Attachment[];
};

export function buildModelMessages(input: ModelMessagesInput): ModelMessage[] {
  return [
    // One system message: some providers accept no more than that.
    { role: "system", content: input.web ? `${input.system}\n\n${input.web}` : input.system },
    ...input.history,
    userMessage(input.text, input.attachments),
  ];
}

/**
 * The end of a conversation that fits in `budget` characters: whole turns,
 * newest kept, starting with something the person said. For an incognito
 * chat, whose history comes from the browser because none is stored.
 */
export function recentTurns<T extends { role: "user" | "assistant"; content: string }>(
  turns: T[],
  budget: number,
): T[] {
  const kept: T[] = [];
  let used = 0;
  for (let index = turns.length - 1; index >= 0; index--) {
    const turn = turns[index];
    if (!turn.content.trim()) continue;
    used += turn.content.length;
    if (used > budget) break;
    kept.unshift(turn);
  }
  while (kept.length > 0 && kept[0].role !== "user") kept.shift();
  return kept;
}

/** What is stored of a message's attachments: names and types, never the data. Null if there are none. */
export function attachmentInfo(attachments: Attachment[]): AttachmentInfo[] | null {
  if (attachments.length === 0) return null;
  return attachments.map(({ name, type }) => ({ name, type }));
}
