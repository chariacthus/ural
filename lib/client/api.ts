import type { ChatRequest, StreamEvent } from "@/lib/chat/contract";

/*
 * How the browser talks to ural's own API. Only same-origin requests are
 * ever made from the browser.
 */

export class ApiError extends Error {
  constructor(public readonly status: number) {
    super(`Request failed with status ${status}`);
    this.name = "ApiError";
  }
}

/**
 * A 401 means the session has ended (the browser's data was cleared or the
 * admin turned the person off). Reloading shows the entry screen.
 */
function sessionEnded(): never {
  window.location.reload();
  throw new ApiError(401);
}

async function check(response: Response): Promise<Response> {
  if (response.ok) return response;
  // Nothing will read this body: let go of the connection.
  void response.body?.cancel().catch(() => {});
  if (response.status === 401) sessionEnded();
  throw new ApiError(response.status);
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await check(await fetch(url, { signal, cache: "no-store" }));
  return (await response.json()) as T;
}

/** Sends JSON and returns the JSON answer (undefined for an empty one). */
export async function sendJson<T = void>(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<T> {
  const response = await check(
    await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * Sends a chat message and calls `onEvent` for every event of the answer as
 * it arrives. Resolves when the stream ends. Rejects with ApiError if the
 * request is refused outright, and with an AbortError if `signal` aborts.
 */
export async function streamChat(
  request: ChatRequest,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await check(
    await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    }),
  );
  if (!response.body) throw new ApiError(502);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const emit = (line: string) => {
    const text = line.trim();
    if (!text) return;
    try {
      onEvent(JSON.parse(text) as StreamEvent);
    } catch {
      // A broken line is skipped; the stream's end still settles the answer.
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      emit(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
  }
  emit(buffer + decoder.decode());
}
