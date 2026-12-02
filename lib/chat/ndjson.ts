import type { StreamEvent } from "./contract";

/*
 * The wire format of POST /api/chat: newline-delimited JSON, one StreamEvent
 * per line.
 */

export const NDJSON_HEADERS = {
  "content-type": "application/x-ndjson; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  // Tells buffering proxies to pass each line on as it comes.
  "x-accel-buffering": "no",
};

const encoder = new TextEncoder();

/** One event as one line. JSON escapes line breaks inside strings, so the line never breaks early. */
export function encodeEvent(event: StreamEvent): Uint8Array {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

export type EventStream = {
  /** The response body. */
  body: ReadableStream<Uint8Array>;
  /** Resolves when `events` has run to its end, whether or not anyone was still reading. */
  finished: Promise<void>;
};

/**
 * Sends a sequence of events as a response body.
 *
 * The events are read to the end even if the browser stops listening: what
 * follows the last event it saw (saving the answer so far) must still happen.
 * `onCancel` is called at that moment, so the source of the events can wind
 * down early. `events` must not throw.
 */
export function streamEvents(events: AsyncIterable<StreamEvent>, onCancel: () => void): EventStream {
  let listening = true;
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of events) {
          // A cancelled stream no longer accepts chunks.
          if (listening) controller.enqueue(encodeEvent(event));
        }
        if (listening) controller.close();
      } finally {
        finish();
      }
    },
    cancel() {
      listening = false;
      onCancel();
    },
  });

  return { body, finished };
}
