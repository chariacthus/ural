import type { Attachment } from "@/lib/chat/contract";
import { formatCount } from "./notices";

/*
 * What a chip in the composer says about an attachment.
 *
 * The contract's Attachment holds only what the server needs. An image's
 * size in pixels and a PDF's page count are known only while the file is
 * being read, so they travel with the attachment under a symbol key.
 * `JSON.stringify` skips symbol keys: these facts are never sent, and never
 * count towards the size of the request.
 */

export const FACTS: unique symbol = Symbol("attachment facts");

/** Known for an image: its size as sent. Known for a PDF: how many pages the document has. */
export type AttachmentFacts = { width: number; height: number } | { pages: number };

/**
 * An attachment as `prepareAttachments` returns it. It is a contract
 * Attachment and can be used as one anywhere. A copy made without the symbol
 * key (through JSON, say) still works and is only described in less detail.
 */
export type PreparedAttachment = Attachment & { readonly [FACTS]?: AttachmentFacts };

export type AttachmentDescription = { name: string; kind: "image" | "text"; detail: string };

function plural(count: number, unit: string): string {
  return `${formatCount(count)} ${unit}${count === 1 ? "" : "s"}`;
}

/** For example ("photo.jpg", "image", "1600 x 1200"), ("report.pdf", "text", "12 pages") or ("notes.md", "text", "3,204 characters"). */
export function describeAttachment(attachment: Attachment): AttachmentDescription {
  const prepared: PreparedAttachment = attachment;
  const facts = prepared[FACTS];
  const { name, kind } = attachment;

  if (attachment.kind === "image") {
    const detail = facts && "width" in facts ? `${facts.width} x ${facts.height}` : "image";
    return { name, kind, detail };
  }
  const detail =
    facts && "pages" in facts
      ? plural(facts.pages, "page")
      : plural(attachment.text.length, "character");
  return { name, kind, detail };
}
