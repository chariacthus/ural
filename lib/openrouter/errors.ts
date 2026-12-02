import "server-only";
import { z } from "zod";
import type { ChatErrorCode } from "@/lib/chat/contract";

/*
 * Turns an OpenRouter failure into the error code the person is shown.
 *
 * A failure arrives in one of two ways: as a non-200 response with a JSON
 * body, or, once the stream has started, as an error chunk inside it. Both
 * carry the same `error` object. The decision is made from the status and
 * from `error.metadata`, never from the English message.
 */

/** What is known about one failed attempt. */
export type Failure = {
  /** The HTTP status, or the `code` of an error chunk. Null when there is none. */
  status: number | null;
  /** OpenRouter's typed error name, e.g. "context_length_exceeded". Often absent. */
  errorType: string | null;
  /** A spending limit on the key or account stopped the request. */
  budget: boolean;
  /** The provider's moderation flagged the message. */
  moderation: boolean;
  /** A 429 from OpenRouter's own free-model cap (per minute or per day), not from a busy provider. */
  ownCap: boolean;
  /** The account's privacy settings rule out every provider of the model. */
  dataPolicy: boolean;
};

const ErrorObject = z.object({
  code: z.number().nullish().catch(null),
  message: z.string().nullish().catch(null),
  metadata: z
    .object({
      error_type: z.string().nullish().catch(null),
      // Present on budget and key-limit rejections.
      limit_source: z.string().nullish().catch(null),
      // Present on moderation rejections.
      reasons: z.array(z.unknown()).nullish().catch(null),
    })
    .nullish()
    .catch(null),
});

const ErrorBody = z.object({ error: z.unknown().optional() });

/** Reads the `error` object of an error chunk. Anything unrecognised reads as "no details". */
export function readError(error: unknown): Failure {
  const parsed = ErrorObject.safeParse(error);
  const metadata = parsed.success ? parsed.data.metadata : null;
  return {
    status: parsed.success ? (parsed.data.code ?? null) : null,
    errorType: metadata?.error_type ?? null,
    budget: typeof metadata?.limit_source === "string",
    moderation: Array.isArray(metadata?.reasons),
    ownCap: false,
    // The one case that only the message tells apart: free models are refused
    // until the account allows their providers' data policies
    // ("No endpoints found matching your data policy").
    dataPolicy: parsed.success && /data policy/i.test(parsed.data.message ?? ""),
  };
}

/** Reads a non-200 response. Its body is JSON when OpenRouter wrote it, and anything at all otherwise. */
export async function readErrorResponse(response: Response): Promise<Failure> {
  const body = ErrorBody.safeParse(await response.json().catch(() => null));
  return {
    ...readError(body.success ? body.data.error : null),
    status: response.status,
    // Only OpenRouter's own cap sends these headers; a busy provider's 429 has none.
    ownCap:
      response.status === 429 &&
      ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"].some((name) =>
        response.headers.has(name),
      ),
  };
}

/**
 * The request or one of its text fields is too big. `payload_too_large` is
 * the whole body rather than the token count, but the advice to the person is
 * the same: send less.
 */
const TOO_LONG_TYPES = new Set([
  "context_length_exceeded",
  "max_tokens_exceeded",
  "token_limit_exceeded",
  "string_too_long",
  "payload_too_large",
]);

/** A content filter or the model itself declined. */
const BLOCKED_TYPES = new Set(["content_policy_violation", "refusal"]);

/**
 * The models asked for are busy, down or gone. 404 is in the list because a
 * free model that was withdrawn since the catalog was cached answers 404, and
 * for the person that is the same as a model being down: the free router can
 * still answer.
 */
const BUSY_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504, 524, 529]);

/**
 * The code for a failure. It never answers "limit": a 429 from OpenRouter's
 * own cap reads as "busy" here, and the caller looks at today's usage to tell
 * the daily limit from the per-minute one.
 */
export function classifyFailure(failure: Failure, privateMode: boolean): ChatErrorCode {
  const { status, errorType } = failure;

  if (errorType !== null && TOO_LONG_TYPES.has(errorType)) return "too-long";
  if ((errorType !== null && BLOCKED_TYPES.has(errorType)) || (status === 403 && failure.moderation)) {
    return "blocked";
  }
  if (status === 401 || status === 402 || (status === 403 && failure.budget)) return "setup";
  // Outside private mode this is the owner's OpenRouter privacy settings, not a busy model.
  if (failure.dataPolicy && !privateMode) return "setup";

  // With zero data retention required, "no provider can serve this" means no
  // provider that keeps nothing, so say that instead of "busy".
  if (privateMode && (status === 404 || status === 503)) return "no-private";

  if (status !== null && BUSY_STATUSES.has(status)) return "busy";
  return "unknown";
}
