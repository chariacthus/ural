/*
 * Which reader a picked file goes to: image, PDF or text.
 *
 * The browser's `file.type` comes from the operating system's extension table
 * and is wrong for most code: Chrome on Linux reports `.ts` as a Qt
 * translation file, `.mts` as video, and Makefile, `.jsx` or `.env` as "".
 * So the name decides first and the type is only a fallback.
 *
 * "text" is also the answer for a file nothing here recognises. That is safe
 * because the text reader looks at the content before accepting anything
 * (see `text.ts`), and it means an unlisted extension such as `.nix` or
 * `.lock` simply works.
 */

export type FileKind = "image" | "pdf" | "text";

/**
 * Extensions known to be text, without the dot. They win over `file.type`,
 * and they are what the file dialog offers (see ACCEPT). `svg` is here on
 * purpose: its source says more to a model than a rasterised copy.
 */
export const TEXT_EXTENSIONS: readonly string[] = (
  "txt md markdown mdx rst log csv tsv json jsonl ndjson json5 xml yaml yml toml ini cfg conf env properties " +
  "html htm css scss sass less svg js mjs cjs jsx ts mts cts tsx vue svelte astro " +
  "py rb php java kt kts swift c h cpp cc cxx hpp cs go rs lua luau dart scala r pl ex exs hs clj zig " +
  "sh bash zsh fish ps1 bat cmd sql graphql gql proto tf gradle cmake tex bib srt vtt diff patch ipynb"
).split(" ");

/**
 * HEIC and HEIF are listed although only Safari can decode them: sending them
 * to the image reader is what produces the "convert it to JPEG or PNG" notice.
 */
const IMAGE_EXTENSIONS: readonly string[] = [
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "webp",
  "gif",
  "avif",
  "bmp",
  "heic",
  "heif",
];

const textExtensions = new Set(TEXT_EXTENSIONS);
const imageExtensions = new Set(IMAGE_EXTENSIONS);

/** The part after the last dot, lowercase. "" for names without a dot and for dotfiles such as `.env`. */
function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function classify(file: { name: string; type: string }): FileKind {
  const extension = extensionOf(file.name.trim());
  const type = file.type.toLowerCase();

  if (extension === "pdf" || type === "application/pdf") return "pdf";
  // Before the image check, so that `.svg` (type image/svg+xml) is read as text.
  if (textExtensions.has(extension)) return "text";
  if (imageExtensions.has(extension) || type.startsWith("image/")) return "image";
  return "text";
}

/**
 * For `<input type="file" accept>`: what the file dialog offers by default.
 *
 * Images are `image/*` rather than a list of formats, for two reasons. On
 * iPhones it is what offers the photo library, and photos picked there are
 * handed over as JPEG instead of HEIC. And on a computer a format this
 * browser cannot decode stays selectable, so the person gets a notice that
 * says what to do instead of a file that is greyed out without explanation.
 *
 * Text and code files can only be listed by extension, because their types
 * are unreliable. Files without an extension (Makefile, Dockerfile) and
 * extensions missing from the list cannot be offered this way: they still
 * work when dropped, or picked after switching the dialog to "all files".
 */
export const ACCEPT: string = [
  "image/*",
  "application/pdf",
  ".pdf",
  ...TEXT_EXTENSIONS.map((extension) => `.${extension}`),
].join(",");
