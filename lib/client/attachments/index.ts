import {
  MAX_IMAGE_DATA_URL_CHARS,
  type Attachment,
} from "@/lib/chat/contract";
import { FACTS, type AttachmentFacts, type PreparedAttachment } from "./describe";
import { readImage } from "./image";
import { classify } from "./kind";
import { cutToFit, jsonBytes, roomLeft, safeName } from "./limits";
import { notice } from "./notices";
import { readTextFile } from "./text";

/*
 * Turning picked, dropped or pasted files into what a chat message carries
 * (PLAN.md section 8.4): images resized to JPEG data URLs, and the text of
 * PDFs, text and code files.
 *
 * Everything happens in the browser and stays in memory. Nothing is written
 * to any storage and nothing is uploaded on its own: the attachments travel
 * with the one message they belong to, and the server keeps only their names
 * and types.
 *
 * The result always fits what the server accepts (the limits in
 * lib/chat/contract.ts and the host's request size), so sending it cannot
 * fail for being too big.
 */

export { describeAttachment, type PreparedAttachment } from "./describe";
export { ACCEPT } from "./kind";

export type Prepared = {
  attachments: PreparedAttachment[];
  /** One plain sentence for each thing the person should know: a file left out, text cut short. */
  notices: string[];
};

/** JSON around an image's data URL: its name, type and punctuation. */
const IMAGE_OVERHEAD_BYTES = 600;

/** The contract's limit on a file's type. */
const MAX_TYPE_CHARS = 100;

function withFacts<A extends Attachment>(attachment: A, facts?: AttachmentFacts): A {
  // Not enumerable, so the facts are never sent with the message.
  if (facts) Object.defineProperty(attachment, FACTS, { value: facts, enumerable: false });
  return attachment;
}

const PDF_PROBLEMS = {
  password: notice.pdfPassword,
  "no-text": notice.pdfNoText,
  damaged: notice.pdfDamaged,
  "too-big": notice.pdfTooBig,
  failed: notice.pdfFailed,
} as const;

/**
 * Adds `files` to the attachments a message already has (`existing`).
 * Rejects only if `signal` aborts.
 */
export async function prepareAttachments(
  files: File[],
  options: { existing?: Attachment[]; signal?: AbortSignal } = {},
): Promise<Prepared> {
  const { signal } = options;
  const attachments: PreparedAttachment[] = [...(options.existing ?? [])];
  const notices: string[] = [];

  for (const file of files) {
    signal?.throwIfAborted();
    const name = safeName(file.name);
    const room = roomLeft(attachments);
    const kind = classify(file);

    if (kind === "image") {
      if (room.images === 0) {
        notices.push(notice.tooManyImages(name));
        continue;
      }
      const maxChars = Math.min(MAX_IMAGE_DATA_URL_CHARS, room.bytes - IMAGE_OVERHEAD_BYTES);
      const read =
        maxChars > 0 ? await readImage(file, maxChars) : ({ ok: false, reason: "no-room" } as const);
      if (!read.ok) {
        notices.push(
          read.reason === "unreadable" ? notice.imageUnreadable(name) : notice.messageFull(name),
        );
        continue;
      }
      if (read.reduced) notices.push(notice.imageReduced(name));
      attachments.push(
        withFacts(
          { kind: "image", name, type: "image/jpeg", dataUrl: read.dataUrl },
          { width: read.width, height: read.height },
        ),
      );
      continue;
    }

    if (room.textFiles === 0) {
      notices.push(notice.tooManyTextFiles(name));
      continue;
    }
    if (room.chars <= 0) {
      notices.push(notice.textFull(name));
      continue;
    }

    let text: string;
    let complete: boolean;
    let facts: AttachmentFacts | undefined;
    if (kind === "pdf") {
      // Loaded only now: pdf.js is large and most people never attach a PDF.
      let read: Awaited<ReturnType<typeof import("./pdf").readPdf>>;
      try {
        const { readPdf } = await import("./pdf");
        read = await readPdf(file, { maxChars: room.chars, signal });
      } catch (error) {
        if (signal?.aborted) throw error;
        read = { ok: false, reason: "failed" };
      }
      if (!read.ok) {
        notices.push(PDF_PROBLEMS[read.reason](name));
        continue;
      }
      if (read.sparse) notices.push(notice.pdfSparse(name));
      ({ text, complete } = read);
      facts = { pages: read.pages };
    } else {
      const read = await readTextFile(file);
      if (!read.ok) {
        notices.push(read.reason === "binary" ? notice.notText(name) : notice.empty(name));
        continue;
      }
      ({ text, complete } = read);
    }

    const fitted = cutToFit(text, room.chars);
    if (!fitted) {
      notices.push(notice.textFull(name));
      continue;
    }
    let attachment: Attachment = {
      kind: "text",
      name,
      type: (file.type || "text/plain").slice(0, MAX_TYPE_CHARS),
      text: fitted.text,
    };
    let cut = fitted.cut || !complete;

    // The size limit counts bytes, and some text takes several bytes per
    // character: shorten until the attachment fits.
    for (let tries = 0; tries < 8 && jsonBytes(attachment) > room.bytes; tries++) {
      const shorter = cutToFit(attachment.text, Math.floor(attachment.text.length * 0.7));
      if (!shorter) break;
      attachment = { ...attachment, text: shorter.text };
      cut = true;
    }
    if (jsonBytes(attachment) > room.bytes) {
      notices.push(notice.messageFull(name));
      continue;
    }

    if (cut) notices.push(notice.textCut(name));
    attachments.push(withFacts(attachment, facts));
  }

  return { attachments, notices };
}
