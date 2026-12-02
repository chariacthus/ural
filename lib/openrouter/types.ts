import type { ChatErrorCode } from "@/lib/chat/contract";

/*
 * The shapes other modules use when they talk to lib/openrouter. Types only,
 * so importing this file never pulls in server code.
 */

/** A free chat model from the catalog. */
export type FreeModel = {
  /** Routable id, e.g. "google/gemma-4-31b-it:free". */
  id: string;
  /** Display name without the "(free)" suffix. */
  name: string;
  /** The part of the id before the slash, e.g. "google". */
  author: string;
  contextLength: number | null;
  /** Accepts image input. */
  vision: boolean;
  /** Has a zero-data-retention endpoint, so it can serve private mode. */
  zdr: boolean;
};

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ModelMessage =
  | { role: "system" | "assistant"; content: string }
  | { role: "user"; content: string | ContentPart[] };

export type CompletionInput = {
  /** One to three free model ids in priority order (primary plus backups). */
  models: string[];
  messages: ModelMessage[];
  /** Zero-data-retention providers only (PLAN.md section 8.8). */
  privateMode: boolean;
  /**
   * Let the model think silently before it writes. Off, the first words come
   * in well under a second instead of after about three (measured on the
   * free models, 2 December 2026); on is worth the wait for code.
   */
  thinking: boolean;
  /** A stable pseudonymous id for the person (never their name or key). */
  personRef: string;
  signal: AbortSignal;
};

export type CompletionEvent =
  | { type: "text"; text: string }
  | {
      type: "end";
      /** The model that actually answered. */
      model: string | null;
      /** False when the stream stopped before the model finished. */
      complete: boolean;
    }
  | { type: "error"; code: ChatErrorCode };
