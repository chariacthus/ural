/*
 * Reading the text of a PDF with pdf.js, in the browser.
 *
 * Nothing imports this file statically. `index.ts` loads it with `import()`
 * the first time a PDF is attached, so pdf.js (about 500 KB, plus a 1.3 MB
 * worker) costs nothing for people who never attach one.
 *
 * The legacy build is used on purpose: the default build needs Chrome 147,
 * Firefox 144 or Safari 26.2, the legacy one carries its own polyfills.
 */
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { isSparse, joinPages, pageText, type TextPiece } from "./pdf-text";

// Written this way, the bundler copies the worker into the site's own static
// files and puts its address here. It is fetched from this site only, and it
// can never be a different version than the pdf.js code that talks to it.
GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/**
 * Where pdf.js fetches character maps from. PDFs in Chinese, Japanese and
 * Korean often need one, and without it their text comes out empty. The
 * files are pdfjs-dist's `cmaps` folder, served by this site from `public/`.
 * The slash at the end is required.
 */
const CMAP_URL = "/pdfjs/cmaps/";

/**
 * The whole file is loaded into memory to be parsed, so a file that could
 * exhaust a phone's memory is refused. PDFs with text in them are rarely
 * anywhere near this size.
 */
const MAX_PDF_BYTES = 50 * 1024 * 1024;

/** pdf.js writes warnings about odd PDFs to the console. Only real errors are let through. */
const ERRORS_ONLY = 0;

export type PdfRead =
  | {
      ok: true;
      text: string;
      /** Pages in the document, read or not. */
      pages: number;
      /** False if reading stopped early because `maxChars` was already exceeded. */
      complete: boolean;
      /** So little text that the pages are most likely scans. */
      sparse: boolean;
    }
  | { ok: false; reason: "password" | "no-text" | "damaged" | "too-big" | "failed" };

function errorName(error: unknown): string {
  const named = typeof error === "object" && error !== null && "name" in error;
  return named && typeof error.name === "string" ? error.name : "";
}

/**
 * The text of a PDF, page by page, until there is more than `maxChars` of
 * it (the caller does the exact cut). Rejects with the signal's reason if
 * `signal` aborts.
 */
export async function readPdf(
  file: Blob,
  options: { maxChars: number; signal?: AbortSignal },
): Promise<PdfRead> {
  const { maxChars, signal } = options;
  if (file.size > MAX_PDF_BYTES) return { ok: false, reason: "too-big" };

  // pdf.js hands this buffer over to its worker; it cannot be used again here.
  const data = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();

  const loadingTask = getDocument({
    data,
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    verbosity: ERRORS_ONLY,
  });
  try {
    const pdf = await loadingTask.promise;

    const pages: string[] = [];
    let chars = 0;
    let pagesRead = 0;
    while (pagesRead < pdf.numPages && chars <= maxChars) {
      // Cancelling is only safe between pages: destroying the document while
      // a page is still loading leaves that request hanging forever.
      signal?.throwIfAborted();
      const page = await pdf.getPage(pagesRead + 1);
      const { items } = await page.getTextContent();
      page.cleanup();

      // Anything without `str` is a structure marker, not text.
      const pieces: TextPiece[] = [];
      for (const item of items) if ("str" in item) pieces.push(item);
      const text = pageText(pieces);
      pages.push(text);
      chars += text.length;
      pagesRead += 1;
    }

    // pdf.js can hand back half of a character pair from a broken font table.
    const text = joinPages(pages).toWellFormed();
    if (!text) return { ok: false, reason: "no-text" };
    return {
      ok: true,
      text,
      pages: pdf.numPages,
      complete: pagesRead === pdf.numPages,
      sparse: isSparse(text, pagesRead),
    };
  } catch (error) {
    signal?.throwIfAborted();
    // pdf.js identifies its errors by name; the names survive minification.
    const name = errorName(error);
    if (name === "PasswordException") return { ok: false, reason: "password" };
    return { ok: false, reason: name === "InvalidPDFException" ? "damaged" : "failed" };
  } finally {
    // Ends this document's worker.
    await loadingTask.destroy();
  }
}
