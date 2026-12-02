import { afterAll, beforeAll, expect, it } from "vitest";
import { streamCompletion } from "@/lib/openrouter";
import { start } from "../../mocks/openrouter-server.mjs";

let server: { url: string; close: () => Promise<void> | void };

beforeAll(async () => {
  server = await start({ port: 0 });
  process.env.OPENROUTER_BASE_URL = `${server.url}/api/v1`;
  process.env.OPENROUTER_API_KEY = "test-openrouter-key";
});
afterAll(async () => {
  await server.close();
});

it("streams text and ends with the model that answered", async () => {
  const events = [];
  for await (const event of streamCompletion({
    models: ["google/gemma-4-31b-it:free"],
    messages: [{ role: "user", content: "hello" }],
    privateMode: false,
      thinking: false,
    personRef: "abc",
    signal: new AbortController().signal,
  })) {
    events.push(event);
  }
  console.log(JSON.stringify(events).slice(0, 600));
  expect(events.at(-1)).toMatchObject({ type: "end", complete: true });
  expect(events.filter((e) => e.type === "text").length).toBeGreaterThan(0);
});
