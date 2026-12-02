import "server-only";
import type { ChatErrorCode, UsageInfo } from "@/lib/chat/contract";

/*
 * Everything ural asks of OpenRouter goes through this module. Nothing else
 * in the codebase talks to OpenRouter or reads OPENROUTER_API_KEY.
 *
 * Hard rule (PLAN.md section 2): only free models are ever requested. Every
 * model id sent must end in ":free" or be the free router "openrouter/free";
 * anything else is a programming error and must throw before a request is
 * made.
 *
 * The base URL comes from OPENROUTER_BASE_URL (default
 * https://openrouter.ai/api/v1) so tests can point it at a local stand-in.
 */

/** The free router: OpenRouter picks any free model. The last resort. */
export const FREE_ROUTER = "openrouter/free";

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

/**
 * Streams one answer. Yields `text` events, then exactly one `end` or `error`.
 *
 * If every model in `models` is busy or unavailable before any text has
 * arrived, it quietly tries once more with the free router (not in private
 * mode), so a busy model falls back without the person noticing. Never throws
 * for upstream failures: they become an `error` event. If `signal` aborts it
 * simply stops.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function* streamCompletion(input: CompletionInput): AsyncGenerator<CompletionEvent, void> {
  throw new Error("streamCompletion is not implemented yet");
}

/**
 * The free chat models available right now, best-known first. Cached for 6
 * hours; a failed refresh keeps the previous list. An empty list means the
 * catalog could not be loaded at all.
 */
export async function getFreeModels(): Promise<FreeModel[]> {
  throw new Error("getFreeModels is not implemented yet");
}

/**
 * Free-model requests used today, from OpenRouter's key endpoint. Cached for
 * 30 seconds unless `fresh` is set. Null when it cannot be read.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getDailyUsage(options?: { fresh?: boolean }): Promise<UsageInfo | null> {
  throw new Error("getDailyUsage is not implemented yet");
}
