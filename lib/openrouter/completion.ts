import "server-only";
import type { ChatErrorCode } from "@/lib/chat/contract";
import { classifyFailure, readErrorResponse, type Failure } from "./errors";
import { assertFreeModels, FREE_ROUTER } from "./free";
import { apiUrl, authorization } from "./http";
import { readChatStream } from "./sse";
import type { CompletionEvent, CompletionInput } from "./types";
import { getDailyUsage, markUsageStale } from "./usage";

/**
 * How long OpenRouter may take to start answering. Generous, because free
 * models that reason can be slow to get going. Once the response has started
 * there is no limit: a long answer may take minutes.
 */
export const FIRST_BYTE_TIMEOUT_MS = 90_000;

/** How one request to OpenRouter turned out. */
type Outcome =
  | { kind: "done"; model: string | null; complete: boolean }
  | { kind: "failed"; code: ChatErrorCode }
  | { kind: "aborted" };

type Opened = { kind: "open"; body: ReadableStream<Uint8Array> } | Exclude<Outcome, { kind: "done" }>;

/**
 * Streams one answer. Yields `text` events, then exactly one `end` or `error`.
 *
 * If every model in `models` is busy or unavailable before any text has
 * arrived, it quietly tries once more with the free router (not in private
 * mode), so a busy model falls back without the person noticing. Never throws
 * for upstream failures: they become an `error` event. If `signal` aborts it
 * simply stops.
 *
 * It does throw, before anything is sent, when `models` is not one to three
 * free model ids: that is a bug in the caller, not an upstream failure.
 */
export async function* streamCompletion(input: CompletionInput): AsyncGenerator<CompletionEvent, void> {
  assertFreeModels(input.models);

  let outcome: Outcome;
  try {
    outcome = yield* attempt(input, input.models);

    // The router chooses among all free models, so it can often still answer
    // when the three that were asked for cannot. Not in private mode: it gives
    // no say over which provider gets the conversation.
    const routerUntried = !input.models.includes(FREE_ROUTER);
    if (outcome.kind === "failed" && outcome.code === "busy" && routerUntried && !input.privateMode) {
      outcome = yield* attempt(input, [FREE_ROUTER]);
    }
  } finally {
    // A request has gone out, so today's count has moved: read it afresh next time.
    markUsageStale();
  }

  if (outcome.kind === "done") {
    yield { type: "end", model: outcome.model, complete: outcome.complete };
  } else if (outcome.kind === "failed") {
    yield { type: "error", code: outcome.code };
  }
}

/** One request: passes the answer text on as it arrives and reports how it ended. */
async function* attempt(
  input: CompletionInput,
  models: string[],
): AsyncGenerator<CompletionEvent, Outcome> {
  const opened = await open(input, models);
  if (opened.kind !== "open") return opened;

  const end = yield* readChatStream(opened.body, input.signal);
  if (input.signal.aborted) return { kind: "aborted" };

  if (!end.sentText) {
    // A 200 response is not yet a success: the first event can be an error.
    if (end.error) return { kind: "failed", code: await errorCode(end.error, input.privateMode) };
    // Closed or cut short with nothing said: the same as a model that is down.
    if (!end.complete) {
      logFailure("no answer text");
      return { kind: "failed", code: "busy" };
    }
  } else if (end.error) {
    logFailure(describe(end.error));
  }
  // Once text has reached the person it is kept, whatever happened next: the
  // answer is marked as cut off instead of being replaced by an error.
  return { kind: "done", model: end.model, complete: end.complete };
}

/** Sends the request and waits for the response to start. */
async function open(input: CompletionInput, models: string[]): Promise<Opened> {
  const auth = authorization();
  if (!auth) {
    logFailure("no key");
    return { kind: "failed", code: "setup" };
  }

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), FIRST_BYTE_TIMEOUT_MS);
  try {
    const response = await fetch(apiUrl("/chat/completions"), {
      method: "POST",
      signal: AbortSignal.any([input.signal, timeout.signal]),
      // No HTTP-Referer or title headers: they would list ural as a public app.
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        models,
        messages: input.messages,
        stream: true,
        user: input.personRef,
        ...(input.thinking ? {} : { reasoning: { enabled: false } }),
        ...(input.privateMode ? { provider: { zdr: true, data_collection: "deny" } } : {}),
      }),
    });
    if (response.ok && response.body) return { kind: "open", body: response.body };

    const failure = await readErrorResponse(response);
    return { kind: "failed", code: await errorCode(failure, input.privateMode) };
  } catch {
    if (input.signal.aborted) return { kind: "aborted" };
    logFailure(timeout.signal.aborted ? "timeout" : "no response");
    return { kind: "failed", code: "busy" };
  } finally {
    clearTimeout(timer);
  }
}

async function errorCode(failure: Failure, privateMode: boolean): Promise<ChatErrorCode> {
  logFailure(describe(failure));
  const code = classifyFailure(failure, privateMode);
  // OpenRouter's own cap is per minute as well as per day, and its 429 looks
  // the same for both. Only today's count tells which one was hit.
  if (code === "busy" && failure.ownCap) {
    const usage = await getDailyUsage({ fresh: true });
    if (usage && usage.used >= usage.limit) return "limit";
  }
  return code;
}

/** The only parts of a failure that are logged: never a message or a response body. */
function describe(failure: Failure): string {
  return [failure.status, failure.errorType].filter((part) => part !== null).join(" ") || "unknown";
}

function logFailure(what: string): void {
  console.error(`[ural] openrouter completion failed: ${what}`);
}
