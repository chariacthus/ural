import "server-only";
import { z } from "zod";
import { readError, type Failure } from "./errors";
import type { CompletionEvent } from "./types";

/*
 * Reads the server-sent events of a streamed chat completion.
 *
 * The stream is a series of lines. Lines that start with "data:" hold a JSON
 * chunk, or the word [DONE] at the very end. Lines that start with ":" are
 * keep-alive comments ("OPENROUTER PROCESSING") and are skipped, as is
 * everything else.
 */

/** How a stream ended. */
export type StreamEnd = {
  /** The model named on the last chunk: the one that actually answered. */
  model: string | null;
  /** True only when the model finished its answer and the stream said so. */
  complete: boolean;
  /** Whether any answer text was passed on before the end. */
  sentText: boolean;
  /** Set when the stream ended with an error chunk. */
  error: Failure | null;
};

/*
 * Only the fields that are read. Each one falls back on its own, so a chunk
 * with something unexpected in one place still gives up the rest.
 */
const Chunk = z.object({
  model: z.string().nullish().catch(null),
  error: z.unknown().optional(),
  choices: z
    .array(
      z.object({
        // `delta.reasoning` and `delta.reasoning_details` (a model's thinking) are left out on purpose.
        delta: z.object({ content: z.string().nullish().catch(null) }).nullish().catch(null),
        finish_reason: z.string().nullish().catch(null),
        error: z.unknown().optional(),
      }),
    )
    .nullish()
    .catch(null),
});
type Chunk = z.infer<typeof Chunk>;

function parseLine(raw: string): Chunk | "done" | null {
  const line = raw.trim();
  if (!line.startsWith("data:")) return null;
  const data = line.slice("data:".length).trim();
  if (data === "[DONE]") return "done";
  try {
    const chunk = Chunk.safeParse(JSON.parse(data));
    return chunk.success ? chunk.data : null;
  } catch {
    return null;
  }
}

/**
 * Yields the answer text piece by piece and returns how the stream ended.
 * Never throws: a connection that breaks is the same as one that closes
 * early. Stops at once when `signal` aborts.
 */
export async function* readChatStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): AsyncGenerator<Extract<CompletionEvent, { type: "text" }>, StreamEnd> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  // Network chunks end anywhere, even inside a character, so text is decoded
  // as a stream and the unfinished last line waits here for its other half.
  let pending = "";
  let model: string | null = null;
  let finishReason: string | null = null;
  let sentText = false;

  /** Waits for more of the stream and returns the lines it completed. */
  async function nextLines(): Promise<{ lines: string[]; closed: boolean }> {
    let result: ReadableStreamReadResult<Uint8Array>;
    try {
      result = await reader.read();
    } catch {
      return { lines: [], closed: true };
    }
    // A last line without a line break still counts.
    if (result.done) return { lines: [pending + decoder.decode()], closed: true };
    pending += decoder.decode(result.value, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    return { lines, closed: false };
  }

  const end = (complete: boolean, error: Failure | null = null): StreamEnd => ({
    model,
    complete,
    sentText,
    error,
  });

  try {
    for (;;) {
      const { lines, closed } = await nextLines();
      for (const line of lines) {
        if (signal.aborted) return end(false);
        const chunk = parseLine(line);
        if (chunk === null) continue;
        // "length" means the provider's output limit cut the answer short.
        if (chunk === "done") return end(finishReason !== "length");

        model = chunk.model ?? model;
        const choice = chunk.choices?.[0];
        const error = chunk.error ?? choice?.error;
        if (error != null) return end(false, readError(error));

        const text = choice?.delta?.content;
        if (text) {
          sentText = true;
          yield { type: "text", text };
        }
        // Sent twice: on the last piece of text and again on the usage chunk.
        finishReason = choice?.finish_reason ?? finishReason;
      }
      // Closed without [DONE]: the answer was cut off.
      if (closed) return end(false);
    }
  } finally {
    // Also runs when the caller stops listening, so the connection is let go.
    await reader.cancel().catch(() => undefined);
  }
}
