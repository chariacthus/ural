/*
 * A stand-in for OpenRouter, for unit and end-to-end tests. No dependencies,
 * no internet: it answers in OpenRouter's own formats from this one file.
 *
 * Run it:
 *
 *   node tests/mocks/openrouter-server.mjs --port 4010
 *
 * (without --port it uses the PORT environment variable, else 4010), and
 * point ural at it:
 *
 *   OPENROUTER_BASE_URL=http://127.0.0.1:4010/api/v1
 *
 * Or start it inside a test:
 *
 *   import { start } from "../../mocks/openrouter-server.mjs";
 *   const server = await start({ port: 0 });        // 0 = any free port
 *   process.env.OPENROUTER_BASE_URL = server.baseUrl;
 *   ...
 *   await server.close();
 *
 * What it serves:
 *
 *   GET  /api/v1/models            the catalog: today's real free models, a
 *        /api/v1/models/user       paid model, a tools-only model, a music
 *                                  model and the free router
 *   GET  /api/v1/endpoints/zdr     zero-data-retention endpoints: only
 *                                  google/gemma-4-31b-it:free can chat
 *   GET  /api/v1/key               the daily counter: limit 50, and `used`
 *                                  goes up by one for every answered request
 *   POST /api/v1/chat/completions  a streamed answer that quotes the last
 *                                  user message. Needs any Bearer token.
 *
 * Put a directive in the LAST user message to change the answer. That works
 * from ural's chat box too.
 *
 *   [[fallback]]         answer as the second model in `models`
 *   [[all-busy]]         429 from a busy provider, unless the request includes
 *                        openrouter/free, which answers as mock/router-pick:free
 *   [[down]]             503 for every request
 *   [[limit]]            429 from OpenRouter's own cap (X-RateLimit-* headers);
 *                        the daily counter stays used up until it is reset
 *   [[too-long]]         400 context_length_exceeded
 *   [[blocked]]          403 moderation error
 *   [[error-first]]      status 200, then an error chunk as the first event
 *   [[midstream-error]]  some text, then an error chunk
 *   [[cut]]              some text, then the stream closes without [DONE]
 *   [[slow]]             20 chunks, 400 ms apart
 *   [[long]]             a long answer: headings, lists, a table, a code block
 *   [[reasoning]]        reasoning deltas and keep-alive comments, then the answer
 *   [[memory:a fact]]    the answer ends with <memory>a fact</memory>
 *   [[forget:a fact]]    the answer ends with <forget>a fact</forget>
 *   [[echo-system]]      the answer is the text of the system messages received
 *   [[echo-request]]     the answer is the request body as a JSON code block,
 *                        with every message's content replaced by its length
 *
 *   [[search:a query]]   if the system message says how to ask for a web
 *                        search (it contains "<search>"), the answer is only
 *                        <search>a query</search>; otherwise ignored
 *   [[search-wordy:q]]   the same, with a sentence before the tag and one after
 *
 * A request for a web search query (lib/search/plan.ts: its system message
 * starts with "You write web search queries.") is answered with a query and
 * nothing else: the person's previous message followed by the latest one.
 * Directives are then read from the latest message only:
 *
 *   [[plan:a query]]     the answer is "a query"
 *   [[plan-none]]        the answer is NONE: nothing needs searching
 *   [[plan-down]]        503 for the query request only
 *   [[plan-chatty]]      a long reply that is no query at all
 *
 * Other rules: a request that asks for zero data retention (provider.zdr) is
 * answered by the first model on the zero-retention list, or with 404 if none
 * of its models is on it. A model id that is not free gets 402, as the real
 * key with its $0 limit would. Once the counter is at 50 every request gets
 * the 429 of [[limit]].
 *
 * Controls for tests:
 *
 *   POST /__mock/reset      forget every request and set the counter to 0
 *   POST /__mock/usage      {"used": 49} sets the counter
 *   GET  /__mock/requests   {"requests": [...]}: for each completion request
 *                           its models, provider, user, the role and length
 *                           of each message, and the NAMES of its headers
 */

import http from "node:http";
import { pathToFileURL } from "node:url";

const FREE_ROUTER = "openrouter/free";
const ROUTER_PICK = "mock/router-pick:free";
const DAILY_LIMIT = 50;
const DEFAULT_PORT = 4010;

const CHUNK_CHARS = 7;
const LONG_CHUNK_CHARS = 28;
const CHUNK_DELAY_MS = 5;
const SLOW_CHUNKS = 20;
const SLOW_DELAY_MS = 400;
const MAX_BODY_BYTES = 8 * 1024 * 1024;

/* ---------- the catalog ---------- */

const API_PATHS = [
  "/api/v1/chat/completions",
  "/api/v1/completions",
  "/api/v1/messages",
  "/api/v1/responses",
];
const CHAT_PARAMETERS = [
  "include_reasoning",
  "max_tokens",
  "reasoning",
  "response_format",
  "seed",
  "temperature",
  "tool_choice",
  "tools",
  "top_p",
];
const FREE_PRICING = { prompt: "0", completion: "0" };

/** One catalog entry in the shape of GET /api/v1/models. */
function catalogModel(id, name, contextLength, inputs, extra = {}) {
  const outputs = extra.outputs ?? ["text"];
  const slug = id.replace(/:free$/, "");
  return {
    id,
    canonical_slug: slug,
    hugging_face_id: null,
    name,
    created: 1790000000,
    description: `${name}: an entry in the stand-in catalog.`,
    context_length: contextLength,
    architecture: {
      modality: `${inputs.join("+")}->${outputs.join("+")}`,
      input_modalities: inputs,
      output_modalities: outputs,
      tokenizer: "Other",
      instruct_type: null,
    },
    pricing: extra.pricing ?? FREE_PRICING,
    top_provider: { context_length: contextLength, max_completion_tokens: 65536, is_moderated: false },
    per_request_limits: null,
    supported_parameters: extra.parameters ?? CHAT_PARAMETERS,
    default_parameters: {},
    supported_voices: null,
    knowledge_cutoff: null,
    expiration_date: null,
    links: { details: `/api/v1/models/${slug}/endpoints` },
    endpoints: API_PATHS,
  };
}

/*
 * The free models OpenRouter listed on 2026-12-01, in its "top weekly" order,
 * followed by entries that must NOT be offered as free chat models.
 */
const CATALOG = [
  catalogModel("nvidia/nemotron-3-ultra-550b-a55b:free", "NVIDIA: Nemotron 3 Ultra (free)", 1000000, ["text"]),
  catalogModel("baidu/ernie-5.5-flash-preview:free", "Baidu: ERNIE-5.5-Flash-Preview (free)", 1024000, ["text"]),
  catalogModel("nvidia/nemotron-3.5-super-vl:free", "NVIDIA: Nemotron 3.5 Super VL (free)", 1000000, ["text", "image", "video"]),
  catalogModel("nvidia/nemotron-3.5-lightning:free", "NVIDIA: Nemotron 3.5 Lightning (free)", 1000000, ["text"]),
  catalogModel("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "NVIDIA: Nemotron 3 Nano Omni (free)", 256000, ["text", "audio", "image", "video"]),
  catalogModel("recursive/flint-v1.0:free", "Recursive: Flint (free)", 262144, ["text"]),
  catalogModel("liquid/lfm-3-1.7b:free", "LiquidAI: LFM3-1.7B (free)", 262144, ["text"]),
  // Free, but it only ever calls tools and never writes text.
  catalogModel("scaledown/toolcall:free", "ScaleDown: Toolcall (free)", 1000000, ["text"], {
    parameters: ["tool_choice", "tools"],
  }),
  // The real name has two spaces before "(free)".
  catalogModel("google/gemma-4-26b-a4b-it:free", "Google: Gemma 4 26B A4B  (free)", 262144, ["image", "text", "video"]),
  catalogModel("google/gemma-4-31b-it:free", "Google: Gemma 4 31B (free)", 262144, ["image", "text", "video"]),
  // Priced at zero per token, but it makes music and is billed per song.
  catalogModel("google/lyria-3-pro-preview", "Google: Lyria 3 Pro Preview", 1048576, ["text", "image"], {
    outputs: ["text", "audio"],
    parameters: ["max_tokens", "response_format", "seed", "temperature", "top_p"],
  }),
  catalogModel("openai/gpt-6.2-astra-pro", "OpenAI: GPT-6.2 Astra Pro", 1050000, ["file", "image", "text"], {
    pricing: {
      prompt: "0.000008",
      completion: "0.00004",
      web_search: "0.01",
      overrides: [{ min_prompt_tokens: 272000, prompt: "0.000016", completion: "0.00006" }],
    },
  }),
  catalogModel(FREE_ROUTER, "Free Models Router", 200000, ["text", "image"]),
];

/** One row in the shape of GET /api/v1/endpoints/zdr. */
function zdrEndpoint(modelId, modelName, providerName, safetyRetention) {
  return {
    name: `${providerName} | ${modelId}`,
    model_id: modelId,
    model_name: modelName,
    context_length: 262144,
    pricing: { prompt: "0", completion: "0", discount: 0 },
    provider_name: providerName,
    tag: providerName.toLowerCase().replaceAll(" ", "-"),
    quantization: "unknown",
    max_completion_tokens: 32768,
    max_prompt_tokens: null,
    supported_parameters: CHAT_PARAMETERS,
    status: 0,
    uptime_last_30m: 100,
    safety_retention: safetyRetention,
  };
}

/*
 * In reality no free chat model had a zero-retention endpoint on 2026-12-01.
 * Gemma 4 31B is given one here so that private mode can be tested.
 */
const ZDR_ENDPOINTS = [
  zdrEndpoint("google/gemma-4-31b-it:free", "Google: Gemma 4 31B", "Google AI Studio", false),
  zdrEndpoint("scaledown/toolcall:free", "ScaleDown: Toolcall", "ScaleDown", false),
  // A "safety retention" row: on the list, but the provider may keep prompts.
  zdrEndpoint("openai/gpt-6.2-astra-pro", "OpenAI: GPT-6.2 Astra Pro", "OpenAI", true),
];
const ZDR_IDS = new Set(ZDR_ENDPOINTS.filter((row) => !row.safety_retention).map((row) => row.model_id));

function catalogResponse(query) {
  let data = CATALOG;
  const maxPrice = query.get("max_price");
  if (maxPrice !== null) {
    // As on the real API, the price filter does not return the router.
    data = data.filter((model) => model.id !== FREE_ROUTER && Number(model.pricing.prompt) <= Number(maxPrice));
  }
  return { data, total_count: data.length, links: { next: null } };
}

function keyResponse(state) {
  return {
    data: {
      label: "sk-or-v1-moc...ock",
      limit: 0,
      limit_remaining: 0,
      limit_reset: null,
      include_byok_in_limit: false,
      usage: 0,
      usage_daily: 0,
      usage_weekly: 0,
      usage_monthly: 0,
      is_free_tier: true,
      is_management_key: false,
      is_provisioning_key: false,
      expires_at: null,
      free_model_daily_requests: {
        limit: DAILY_LIMIT,
        remaining: Math.max(0, DAILY_LIMIT - state.used),
        used: state.used,
      },
      rate_limit: { interval: "10s", requests: 20, note: "This field is deprecated and safe to ignore." },
    },
  };
}

/* ---------- answers ---------- */

const LONG_ANSWER = `# A long mock answer

This answer is long on purpose, so that scrolling, streaming and every kind of Markdown block can be checked in one go.

## A list

- First point, with **bold** and *italic* text
- Second point, with \`inline code\`
- Third point, with a [link](https://example.com)

1. Step one
2. Step two
3. Step three

## A table

| Model | Context | Images |
| --- | --- | --- |
| Gemma 4 31B | 262,144 | yes |
| Flint | 262,144 | no |
| ERNIE 5.5 Flash | 1,024,000 | no |

## A code block

\`\`\`lua
local function greet(name)
  print("Hello, " .. name)
end

greet("ural")
\`\`\`

> A quote, so that block quotes are covered as well.

## And some more text

The first ridge is the darkest. Behind it the second one is a little lighter, and the third is lighter still, until the last line of peaks is hard to tell from the sky. Mist lies in the valleys between them and moves slowly.

Nothing in this paragraph means anything. It is here so that the answer is long enough to fill a phone screen several times over, which is what a test of scrolling needs.

That is the end of the long mock answer.`;

const THOUGHTS = [
  "The person sent a test message. ",
  "I should think about it for a moment. ",
  "Now I know what to say.",
];

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The text of a message: the string itself, or its text parts joined. */
function textOf(content) {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

/** `[[name]]` and `[[name:argument]]` in a text, as a Map of name to argument. */
function directivesIn(text) {
  const found = new Map();
  for (const match of text.matchAll(/\[\[([a-z-]+)(?::([^\]]*))?\]\]/g)) {
    found.set(match[1], (match[2] ?? "").trim());
  }
  return found;
}

function quote(text) {
  const shown = text.length > 200 ? `${text.slice(0, 200)}…` : text;
  return (shown.trim() || "(no text)")
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

/** The request body with what people wrote replaced by how long it was. */
function withoutContents(body) {
  return {
    ...body,
    messages: body.messages.map((message) => ({
      role: message.role,
      content:
        typeof message.content === "string"
          ? message.content.length
          : message.content.map((part) => ({
              type: part.type,
              length: part.type === "text" ? part.text.length : part.image_url.url.length,
            })),
    })),
  };
}

const QUERY_REQUEST_MARK = "You write web search queries.";
const LATEST_MARK = "Latest message from the user:\n";

/** The parts of a request for a web search query, or null for an ordinary request. */
function queryRequest(body) {
  const system = body.messages.find((message) => message.role === "system");
  if (!system || !textOf(system.content).startsWith(QUERY_REQUEST_MARK)) return null;
  const user = body.messages.findLast((message) => message.role === "user");
  const text = user ? textOf(user.content) : "";
  const at = text.lastIndexOf(LATEST_MARK);
  const latest = at < 0 ? text : text.slice(at + LATEST_MARK.length);
  const earlier = (at < 0 ? "" : text.slice(0, at))
    .split("\n")
    .filter((line) => line.startsWith("User: "))
    .map((line) => line.slice("User: ".length));
  return { latest, previous: earlier.at(-1) ?? "" };
}

const withoutDirectives = (text) => text.replace(/\[\[[^\]]*\]\]/g, " ").replace(/\s+/g, " ").trim();

function queryText(parts, directives) {
  if (directives.has("plan-none")) return "NONE";
  if (directives.has("plan-chatty")) return `I am sorry, but I cannot browse the web. ${"Here is a thought. ".repeat(30)}`;
  if (directives.has("plan")) return directives.get("plan");
  return withoutDirectives(`${parts.previous} ${parts.latest}`);
}

function answerText(body, directives, lastUserText) {
  const told = body.messages
    .filter((message) => message.role === "system")
    .some((message) => textOf(message.content).includes("<search>"));
  if (told && directives.has("search")) return `<search>${directives.get("search")}</search>`;
  if (told && directives.has("search-wordy")) {
    return `Let me look that up.\n\n<search>${directives.get("search-wordy")}</search>\n\nOne moment.`;
  }
  let text = `**Mock answer.** You said:\n\n${quote(lastUserText)}`;
  if (directives.has("long")) text = LONG_ANSWER;
  if (directives.has("echo-system")) {
    const system = body.messages.filter((message) => message.role === "system");
    text = system.map((message) => textOf(message.content)).join("\n\n") || "(no system message)";
  }
  if (directives.has("echo-request")) {
    text = `\`\`\`json\n${JSON.stringify(withoutContents(body), null, 2)}\n\`\`\``;
  }
  if (directives.has("memory")) text += `\n\n<memory>${directives.get("memory")}</memory>`;
  if (directives.has("forget")) text += `\n\n<forget>${directives.get("forget")}</forget>`;
  return text;
}

/** Cuts a text into pieces of `size` characters without splitting an emoji. */
function piecesOf(text, size) {
  const characters = Array.from(text);
  const pieces = [];
  for (let i = 0; i < characters.length; i += size) {
    pieces.push(characters.slice(i, i + size).join(""));
  }
  return pieces;
}

/** Cuts a text into exactly `count` pieces (fewer only if it is shorter than that). */
function splitInto(text, count) {
  const characters = Array.from(text);
  const pieces = [];
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * characters.length) / count);
    const to = Math.floor(((i + 1) * characters.length) / count);
    if (to > from) pieces.push(characters.slice(from, to).join(""));
  }
  return pieces;
}

/* ---------- request checks ---------- */

const ROLES = new Set(["system", "developer", "user", "assistant", "tool"]);
const PROVIDER_KEYS = new Set([
  "allow_fallbacks",
  "data_collection",
  "enforce_distillable_text",
  "ignore",
  "max_price",
  "only",
  "options",
  "order",
  "preferred_max_latency",
  "preferred_min_throughput",
  "quantizations",
  "require_parameters",
  "sort",
  "tee",
  "zdr",
]);

function partProblem(part) {
  if (!isObject(part)) return "a content part must be an object";
  if (part.type === "text") return typeof part.text === "string" ? null : "a text part needs a text string";
  if (part.type === "image_url") {
    const url = isObject(part.image_url) ? part.image_url.url : undefined;
    return typeof url === "string" && /^(?:data:image\/|https:\/\/)/.test(url)
      ? null
      : "an image_url part needs image_url.url as a data: or https: URL";
  }
  return `unknown content part type: ${String(part.type)}`;
}

function messageProblem(message) {
  if (!isObject(message) || !ROLES.has(message.role)) return "every message needs a known role";
  if (typeof message.content === "string") return null;
  if (!Array.isArray(message.content)) return "message content must be a string or an array of parts";
  if (message.role !== "user") return "only user messages may use content parts";
  for (const part of message.content) {
    const problem = partProblem(part);
    if (problem) return problem;
  }
  return null;
}

/** Why a completion request is not valid, or null if it is. */
function requestProblem(body) {
  if (!isObject(body)) return "the request body must be a JSON object";
  if (body.stream !== true) return "this stand-in only streams: send stream: true";

  if (body.model !== undefined && typeof body.model !== "string") return "model must be a string";
  if (body.models !== undefined) {
    const valid = Array.isArray(body.models) && body.models.every((id) => typeof id === "string" && id);
    if (!valid) return "models must be an array of model ids";
  }
  if (modelsOf(body).length === 0) return "No models provided";

  if (!Array.isArray(body.messages) || body.messages.length === 0) return "messages must be a non-empty array";
  for (const message of body.messages) {
    const problem = messageProblem(message);
    if (problem) return problem;
  }

  if (body.user !== undefined && typeof body.user !== "string") return "user must be a string";
  if (body.provider !== undefined) {
    if (!isObject(body.provider)) return "provider must be an object";
    const unknown = Object.keys(body.provider).find((key) => !PROVIDER_KEYS.has(key));
    if (unknown) return `unknown provider option: ${unknown}`;
  }
  return null;
}

/** `model` is tried first, then `models` in order. */
function modelsOf(body) {
  return [...(body.model ? [body.model] : []), ...(body.models ?? [])];
}

/* ---------- responses ---------- */

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

/** An error in OpenRouter's shape: `error.code` repeats the HTTP status. */
function sendError(res, status, message, metadata, headers) {
  sendJson(res, status, { error: { code: status, message, ...(metadata ? { metadata } : {}) } }, headers);
}

function hasKey(req) {
  return /^Bearer \S+$/.test(req.headers.authorization ?? "");
}

function sendNoKey(res) {
  // The real body, as seen on 2026-12-01: no metadata, message before code.
  sendJson(res, 401, { error: { message: "No cookie auth credentials found", code: 401 } });
}

function nextMidnightUtcMs() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
}

/** The 429 of OpenRouter's own free-model cap: the only one with X-RateLimit-* headers. */
function sendOwnCap(res) {
  sendError(
    res,
    429,
    "Rate limit exceeded: free-models-per-day",
    { error_type: "rate_limit_exceeded" },
    {
      "X-RateLimit-Limit": String(DAILY_LIMIT),
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": String(nextMidnightUtcMs()),
    },
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readJson(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY_BYTES) throw new Error("body too large");
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

/** Streams one answer as server-sent events, the way OpenRouter does. */
async function streamAnswer(res, { id, model, text, directives }) {
  let open = true;
  res.on("close", () => {
    open = false;
  });
  // A client that goes away mid-answer is normal here, not an error.
  res.on("error", () => {});

  const chunk = (delta, finishReason = null, extra = {}) => ({
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        delta,
        finish_reason: finishReason,
        ...(finishReason ? { native_finish_reason: finishReason } : {}),
      },
    ],
    ...extra,
  });
  const send = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
  const comment = () => res.write(": OPENROUTER PROCESSING\n\n");
  const sendErrorChunk = (code, message, errorType) =>
    send(
      chunk({ content: "" }, "error", {
        provider: "Mock",
        error: { code, message, metadata: { error_type: errorType } },
      }),
    );

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Generation-Id": id,
  });
  comment();

  if (directives.has("error-first")) {
    sendErrorChunk(429, "Rate limit exceeded", "rate_limit_exceeded");
    res.end();
    return;
  }

  if (directives.has("reasoning")) {
    for (const thought of THOUGHTS) {
      await sleep(CHUNK_DELAY_MS);
      if (!open) return;
      comment();
      send(
        chunk({
          role: "assistant",
          content: "",
          reasoning: thought,
          reasoning_details: [{ type: "reasoning.text", text: thought, format: "unknown", index: 0 }],
        }),
      );
    }
  }

  const slow = directives.has("slow");
  const pieces = slow
    ? splitInto(text, SLOW_CHUNKS)
    : piecesOf(text, directives.has("long") ? LONG_CHUNK_CHARS : CHUNK_CHARS);
  const interrupted = directives.has("midstream-error") || directives.has("cut");
  const count = interrupted ? Math.max(1, Math.floor(pieces.length / 2)) : pieces.length;

  for (let i = 0; i < count; i++) {
    if (i > 0) await sleep(slow ? SLOW_DELAY_MS : CHUNK_DELAY_MS);
    if (!open) return;
    send(chunk({ role: "assistant", content: pieces[i] }));
  }

  if (interrupted) {
    if (directives.has("midstream-error")) sendErrorChunk(502, "Provider returned error", "provider_unavailable");
    res.end();
    return;
  }

  // As on the real API: the finish reason arrives on its own chunk, then once
  // more on the usage chunk, and only then [DONE].
  const last = { role: "assistant", content: "" };
  const completionTokens = Math.ceil(text.length / 4);
  send(chunk(last, "stop"));
  send(
    chunk(last, "stop", {
      usage: {
        prompt_tokens: 8,
        completion_tokens: completionTokens,
        total_tokens: 8 + completionTokens,
        completion_tokens_details: { reasoning_tokens: 0 },
        cost: 0,
      },
    }),
  );
  res.write("data: [DONE]\n\n");
  res.end();
}

async function handleCompletion(req, res, state) {
  if (!hasKey(req)) return sendNoKey(res);

  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendError(res, 400, "The request body is not valid JSON");
  }
  const problem = requestProblem(body);
  if (problem) return sendError(res, 400, problem, { error_type: "invalid_request" });

  const models = modelsOf(body);
  state.requests.push({
    // True for a request that asks for a web search query (lib/search/plan.ts).
    query: queryRequest(body) !== null,
    models,
    provider: body.provider ?? null,
    user: body.user ?? null,
    messages: body.messages.map((message) => ({
      role: message.role,
      length: textOf(message.content).length,
      images: Array.isArray(message.content)
        ? message.content.filter((part) => part.type === "image_url").length
        : 0,
    })),
    // Names only: the Authorization value must never be readable from here.
    headers: Object.keys(req.headers).sort(),
  });

  const paid = models.find((id) => id !== FREE_ROUTER && !id.endsWith(":free"));
  if (paid) {
    return sendError(res, 402, `Insufficient credits to use ${paid}: this key has a $0 limit`, {
      error_type: "payment_required",
    });
  }

  const lastUser = body.messages.findLast((message) => message.role === "user");
  const query = queryRequest(body);
  // A query request quotes the conversation: only its latest message gives orders.
  const lastUserText = query ? query.latest : lastUser ? textOf(lastUser.content) : "";
  const directives = directivesIn(lastUserText);

  if (directives.has("limit")) state.used = Math.max(state.used, DAILY_LIMIT);
  if (state.used >= DAILY_LIMIT) return sendOwnCap(res);

  if (directives.has("down") || (query && directives.has("plan-down"))) {
    return sendError(res, 503, "Provider returned error", { error_type: "provider_overloaded" });
  }
  const viaRouter = models.includes(FREE_ROUTER);
  if (directives.has("all-busy") && !viaRouter) {
    return sendError(res, 429, "Rate limit exceeded", {
      error_type: "rate_limit_exceeded",
      provider_code: "rate_limited",
    });
  }
  if (directives.has("too-long")) {
    return sendError(
      res,
      400,
      "This endpoint's maximum context length is 262144 tokens. Please reduce the length of the messages.",
      { error_type: "context_length_exceeded" },
    );
  }
  if (directives.has("blocked")) {
    return sendError(res, 403, "Your input was flagged by the provider's moderation.", {
      reasons: ["harassment"],
      flagged_input: lastUserText.slice(0, 100),
      provider_name: "Mock",
      model_slug: models[0],
    });
  }

  const candidates = body.provider?.zdr === true ? models.filter((id) => ZDR_IDS.has(id)) : models;
  if (candidates.length === 0) {
    return sendError(res, 404, "No allowed providers are available for the selected model.");
  }

  let model = directives.has("fallback") ? (candidates[1] ?? candidates[0]) : candidates[0];
  // With every listed model busy, the router at the end of the list answers.
  if (directives.has("all-busy")) model = FREE_ROUTER;
  // The router never answers under its own name: chunks carry the model it chose.
  if (model === FREE_ROUTER) model = ROUTER_PICK;

  state.used += 1;
  state.generations += 1;
  await streamAnswer(res, {
    id: `gen-mock-${state.generations}`,
    model,
    text: query ? queryText(query, directives) : answerText(body, directives, lastUserText),
    // A query is one plain line, whatever the message asked the answer to be.
    directives: query ? new Map() : directives,
  });
}

async function handleUsage(req, res, state) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    body = null;
  }
  if (!isObject(body) || !Number.isInteger(body.used) || body.used < 0) {
    return sendError(res, 400, 'Expected a body like {"used": 49}');
  }
  state.used = body.used;
  res.writeHead(204).end();
}

function newState() {
  return { used: 0, generations: 0, requests: [] };
}

async function handle(req, res, state) {
  const url = new URL(req.url ?? "/", "http://stand-in");
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/v1/models":
      return sendJson(res, 200, catalogResponse(url.searchParams));
    case "GET /api/v1/models/user":
      return hasKey(req) ? sendJson(res, 200, catalogResponse(url.searchParams)) : sendNoKey(res);
    case "GET /api/v1/endpoints/zdr":
      return sendJson(res, 200, { data: ZDR_ENDPOINTS });
    case "GET /api/v1/key":
      return hasKey(req) ? sendJson(res, 200, keyResponse(state)) : sendNoKey(res);
    case "POST /api/v1/chat/completions":
      return handleCompletion(req, res, state);
    case "POST /__mock/reset":
      Object.assign(state, newState());
      return res.writeHead(204).end();
    case "POST /__mock/usage":
      return handleUsage(req, res, state);
    case "GET /__mock/requests":
      return sendJson(res, 200, { requests: state.requests });
    default:
      return sendError(res, 404, "Not Found");
  }
}

/**
 * Starts a stand-in server. Each one has its own counter and request list.
 *
 * @param {{ port?: number }} [options] The port to listen on; 0 or nothing picks a free one.
 * @returns {Promise<{ url: string, baseUrl: string, close: () => Promise<void> }>}
 *   `url` is the server's origin (for the /__mock controls), `baseUrl` is
 *   what OPENROUTER_BASE_URL should be, and `close` stops the server.
 */
export async function start({ port = 0 } = {}) {
  const state = newState();
  const server = http.createServer((req, res) => {
    handle(req, res, state).catch(() => {
      if (res.headersSent) res.destroy();
      else sendError(res, 500, "Internal Server Error", { error_type: "server" });
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    baseUrl: `${url}/api/v1`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function portFromCommandLine() {
  const at = process.argv.indexOf("--port");
  const value = at === -1 ? (process.env.PORT ?? DEFAULT_PORT) : process.argv[at + 1];
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Not a port number: ${value}`);
  }
  return port;
}

// Only when run as a program, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start({ port: portFromCommandLine() });
  console.log(`OpenRouter stand-in is listening. Set OPENROUTER_BASE_URL=${server.baseUrl}`);
}
