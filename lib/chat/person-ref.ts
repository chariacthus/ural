import "server-only";
import { createHash } from "node:crypto";

/**
 * The id OpenRouter gets for a person, so it can tell people apart without
 * learning who they are: the start of a SHA-256 of the person's id. It is the
 * same on every request and says nothing about the person's name or key.
 */
export function personRef(personId: string): string {
  return createHash("sha256").update(personId, "utf8").digest("hex").slice(0, 16);
}
