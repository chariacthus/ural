import { describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/chat/contract";
import { encodeEvent, NDJSON_HEADERS, streamEvents } from "@/lib/chat/ndjson";
import { parseEvents } from "./helpers";

const decoder = new TextDecoder();

const start: StreamEvent = {
  type: "start",
  chat: { id: "c1", title: "Hi", privateMode: false, updatedAt: "2026-12-02T00:00:00.000Z" },
  isNew: true,
};
const done: StreamEvent = { type: "done", model: "a/model:free", complete: true, memories: 0 };

describe("encodeEvent", () => {
  it("writes one event as one line of JSON", () => {
    expect(decoder.decode(encodeEvent(done))).toBe(
      '{"type":"done","model":"a/model:free","complete":true,"memories":0}\n',
    );
  });

  it("keeps line breaks in the text from splitting the line", () => {
    const line = decoder.decode(encodeEvent({ type: "delta", text: "one\ntwo\r\nthree ü" }));

    expect(line.indexOf("\n")).toBe(line.length - 1);
    expect(JSON.parse(line)).toEqual({ type: "delta", text: "one\ntwo\r\nthree ü" });
  });
});

describe("NDJSON_HEADERS", () => {
  it("declares the format and forbids caching, sniffing and buffering", () => {
    expect(NDJSON_HEADERS).toEqual({
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-accel-buffering": "no",
    });
  });
});

describe("streamEvents", () => {
  it("sends every event in order and then ends the body", async () => {
    const events: StreamEvent[] = [start, { type: "delta", text: "Hel" }, { type: "delta", text: "lo" }, done];
    const onCancel = vi.fn();

    const { body, finished } = streamEvents(
      (async function* () {
        yield* events;
      })(),
      onCancel,
    );

    expect(parseEvents(await new Response(body).text())).toEqual(events);
    await finished;
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("delivers an event as soon as it exists, before the next one is ready", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));

    const { body } = streamEvents(
      (async function* () {
        yield start;
        await gate;
        yield done;
      })(),
      vi.fn(),
    );
    const reader = body.getReader();

    const first = await reader.read();
    expect(parseEvents(decoder.decode(first.value))).toEqual([start]);

    release();
    const second = await reader.read();
    expect(parseEvents(decoder.decode(second.value))).toEqual([done]);
    expect((await reader.read()).done).toBe(true);
  });

  it("reads the events to the end after the reader has gone, and says so", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reachedEnd = false;
    let finishedYet = false;

    const { body, finished } = streamEvents(
      (async function* () {
        yield start;
        await gate;
        yield { type: "delta", text: "nobody hears this" };
        yield done;
        reachedEnd = true;
      })(),
      // Cancelling is the source's cue to wind down.
      () => release(),
    );
    void finished.then(() => (finishedYet = true));

    const reader = body.getReader();
    await reader.read();
    expect(finishedYet).toBe(false);

    await reader.cancel();
    await finished;
    expect(reachedEnd).toBe(true);
  });
});
