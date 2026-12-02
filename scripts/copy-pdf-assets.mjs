// pdf.js needs its character maps (for Chinese, Japanese and Korean PDFs)
// served by this site. They ship in the pdfjs-dist package; this copies them
// into public/pdfjs/cmaps before a build or a dev run. The copy is not
// committed (see .gitignore), so it can never go stale against the package.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";

const from = "node_modules/pdfjs-dist/cmaps";
const to = "public/pdfjs/cmaps";

if (!existsSync(from)) {
  console.warn("[ural] pdfjs-dist is not installed: PDF character maps were not copied.");
  process.exit(0);
}
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
