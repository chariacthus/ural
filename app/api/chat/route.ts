import { after } from "next/server";
import { empty, route } from "@/lib/api/route";
import { answerEvents } from "@/lib/chat/answer";
import { ChatRequest, titleFromText, type ChatSummary } from "@/lib/chat/contract";
import { attachmentInfo, buildModelMessages } from "@/lib/chat/model-messages";
import { NDJSON_HEADERS, streamEvents } from "@/lib/chat/ndjson";
import { personRef } from "@/lib/chat/person-ref";
import { saveOnce, type Reply } from "@/lib/chat/save-once";
import { getChat, loadHistory } from "@/lib/chat/store";
import { buildSystemPrompt, type PromptInput } from "@/lib/prompt";

/*
 * POST /api/chat (PLAN.md section 8.1): one message in, the answer out as a
 * stream of events, one JSON object per line (`StreamEvent` in
 * lib/chat/contract.ts).
 *
 *   a chat that is not this person's   404, empty body
 *   otherwise                          200 and the stream: `start`, the text
 *                                      as `delta`s, then `done` or `error`
 *
 * A turn is stored once the answer has text, also when the answer broke off
 * or the person stopped listening. Without any answer text nothing is stored.
 */

/** An answer may take as long as Vercel's Hobby plan allows. */
export const maxDuration = 300;

/**
 * How much of the earlier conversation goes to the model with each message:
 * 60,000 characters, about 20,000 tokens at 3 characters per token. That is
 * enough to keep a long chat coherent and still leaves the smaller free
 * models room for the new message and the answer.
 */
const HISTORY_BUDGET_CHARS = 60_000;

/** A chat that starts with this message. Its row is created when the first answer is saved. */
function newChat(body: ChatRequest): ChatSummary {
  // A message can be files with nothing typed; then the first file names the chat.
  const titleSource = body.text.trim() ? body.text : (body.attachments?.[0]?.name ?? "");
  return {
    id: crypto.randomUUID(),
    title: titleFromText(titleSource),
    privateMode: body.privateMode ?? false,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * What the system prompt is filled in with. Milestone 3 adds the person's
 * memories and the country from the `x-vercel-ip-country` header here.
 */
function promptInput(): PromptInput {
  return { memories: [], date: new Date(), country: null };
}

export const POST = route({ access: "person", body: ChatRequest }, async ({ request, body, person }) => {
  const stored = body.chatId ? await getChat(person.id, body.chatId) : null;
  if (body.chatId && !stored) return empty(404);

  // An existing chat keeps its own private mode; the request's is only for a new one.
  const chat = stored ?? newChat(body);
  const isNew = !stored;
  const attachments = body.attachments ?? [];

  const messages = buildModelMessages({
    system: buildSystemPrompt(promptInput()),
    history: stored ? await loadHistory(person.id, chat.id, HISTORY_BUDGET_CHARS) : [],
    text: body.text,
    attachments,
  });

  // The model is asked only for as long as someone listens: both the request
  // ending and the response stream being cancelled stop it.
  const upstream = new AbortController();
  request.signal.addEventListener("abort", () => upstream.abort(), { once: true });

  const reply: Reply = { text: "", model: null };
  const save = saveOnce(
    {
      personId: person.id,
      chat: { id: chat.id, isNew, title: chat.title, privateMode: chat.privateMode },
      // Stored: what was typed, and the files' names and types. File text
      // and image data go to the model and nowhere else.
      user: { content: body.text, attachments: attachmentInfo(attachments) },
    },
    reply,
  );

  const { body: stream, finished } = streamEvents(
    answerEvents({
      chat,
      isNew,
      text: body.text,
      hasImage: attachments.some((attachment) => attachment.kind === "image"),
      requestedModel: body.model,
      messages,
      personRef: personRef(person.id),
      signal: upstream.signal,
      reply,
      save,
    }),
    () => upstream.abort(),
  );

  // The safety net. Normally the turn is saved before the stream ends, and
  // this finds nothing left to do. When the person leaves mid-answer, the
  // platform may drop any work not registered here, so this is what keeps the
  // function alive until the text that did arrive is stored.
  after(async () => {
    await finished;
    await save();
  });

  return new Response(stream, { headers: NDJSON_HEADERS });
});
