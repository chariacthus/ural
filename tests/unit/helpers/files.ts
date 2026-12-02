import { readFileSync } from "node:fs";

/** Reads a file of the repository, given its path from the repository root. */
export function readProjectFile(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
}
