import { MAX_FILE_TEXT_CHARS, MAX_IMAGES, MAX_TEXT_FILES } from "@/lib/chat/contract";

/*
 * What the person is told when a file was left out or changed. Every notice
 * names the file, says what happened in plain words and, where there is
 * something they can do about it, says what.
 */

/** Numbers are written the English way ("100,000") whatever the browser's language: the app's text is English. */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

const textLimit = formatCount(MAX_FILE_TEXT_CHARS);

export const notice = {
  tooManyImages: (name: string) =>
    `${name} was left out: one message can carry ${MAX_IMAGES} images at most.`,

  tooManyTextFiles: (name: string) =>
    `${name} was left out: one message can carry ${MAX_TEXT_FILES} PDF, text or code files at most.`,

  textFull: (name: string) =>
    `${name} was left out: the files in this message already hold the ${textLimit} characters of text one message can carry.`,

  messageFull: (name: string) =>
    `${name} was left out: this message is already as large as it can be.`,

  textCut: (name: string) =>
    `Only the first part of ${name} is included: the files in one message can hold ${textLimit} characters of text in total.`,

  imageReduced: (name: string) =>
    `${name} was made smaller than usual so that the message stays within its size limit.`,

  imageUnreadable: (name: string) =>
    `${name} could not be opened as an image. Convert it to JPEG or PNG and try again.`,

  pdfPassword: (name: string) =>
    `${name} is protected by a password, so it could not be read. Save a copy without the password and try again.`,

  pdfNoText: (name: string) =>
    `${name} has no text in it, most likely because it is a scan. Send photos or screenshots of its pages instead.`,

  pdfSparse: (name: string) =>
    `${name} has very little text in it. If it is a scan, send photos or screenshots of its pages instead.`,

  pdfDamaged: (name: string) =>
    `${name} could not be read: the file is damaged or is not really a PDF.`,

  pdfTooBig: (name: string) =>
    `${name} is too big to read here. Copy the part you need into the message instead.`,

  pdfFailed: (name: string) =>
    `${name} could not be read here. Try again, or copy its text into the message.`,

  notText: (name: string) =>
    `${name} cannot be read: ural takes images, PDFs, and text or code files.`,

  empty: (name: string) => `${name} is empty, so it was left out.`,
} as const;
