/*
 * Turning what pdf.js finds on a page into readable text. Kept apart from
 * `pdf.ts` so it can be unit tested without loading pdf.js.
 */

/** The part of a pdf.js text item that is used here. */
export type TextPiece = { str: string; hasEOL: boolean };

/**
 * One page as lines of text. pdf.js already gives the gaps between words as
 * pieces of their own, so pieces are joined as they are and a line break is
 * added only where pdf.js saw a line end.
 */
export function pageText(pieces: readonly TextPiece[]): string {
  let text = "";
  for (const piece of pieces) text += piece.hasEOL ? `${piece.str}\n` : piece.str;
  return text
    .replace(/[^\S\n]+$/gm, "") // spaces at the end of a line
    .replace(/\n{3,}/g, "\n\n") // more than one blank line in a row
    .trim();
}

/** The pages of a document as one text, with a blank line between pages. Pages without text are left out. */
export function joinPages(pages: readonly string[]): string {
  return pages.filter(Boolean).join("\n\n");
}

/** Fewer visible characters per page than this is not real page text: page numbers at best. */
const SPARSE_CHARS_PER_PAGE = 25;

/**
 * Whether the text is so thin that the document is most likely scanned
 * pages with a stray page number or stamp on them. pdf.js does not read
 * text out of pictures.
 */
export function isSparse(text: string, pagesRead: number): boolean {
  const visible = text.replace(/\s/g, "").length;
  return visible < pagesRead * SPARSE_CHARS_PER_PAGE;
}
