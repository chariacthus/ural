import { after } from "next/server";
import { countryCode } from "@/lib/api/client-ip";
import { empty, route } from "@/lib/api/route";
import { answerEvents } from "@/lib/chat/answer";
import { ChatRequest, titleFromText, type ChatSummary } from "@/lib/chat/contract";
import { attachmentInfo, recentTurns } from "@/lib/chat/model-messages";
import { NDJSON_HEADERS, streamEvents } from "@/lib/chat/ndjson";
import { personRef } from "@/lib/chat/person-ref";
import { saveOnce, type Reply } from "@/lib/chat/save-once";
import { getChat, loadHistory } from "@/lib/chat/store";
import { addMemories, forgetMatching, memoriesForPrompt } from "@/lib/memory/store";
import { buildSystemPrompt } from "@/lib/prompt";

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
 *
 * An incognito chat (`incognito: true`) stores nothing at all: no chat, no
 * messages, no memory. The browser sends the conversation so far with each
 * message, and what ural remembers about the person is not used either.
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

export const POST = route({ access: "person", body: ChatRequest }, async ({ request, body, person }) => {
  const incognito = body.incognito === true;
  const stored = body.chatId ? await getChat(person.id, body.chatId) : null;
  if (body.chatId && !stored) return empty(404);

  // An existing chat keeps its own private mode; the request's is only for a new one.
  const chat = incognito ? null : (stored ?? newChat(body));
  const isNew = !incognito && !stored;
  const attachments = body.attachments ?? [];

  // The system prompt (PLAN.md section 9) knows what ural remembers about the
  // person, today's date, and the country the request came from, which picks
  // the emergency and crisis numbers. The country is used here and not kept.
  const [memories, history] = await Promise.all([
    incognito ? [] : memoriesForPrompt(person.id),
    incognito
      ? recentTurns(body.history ?? [], HISTORY_BUDGET_CHARS)
      : stored
        ? loadHistory(person.id, stored.id, HISTORY_BUDGET_CHARS)
        : [],
  ]);
  const system = buildSystemPrompt({
    memories,
    date: new Date(),
    country: countryCode(request.headers),
    incognito,
  });

  // The model is asked only for as long as someone listens: both the request
  // ending and the response stream being cancelled stop it.
  const upstream = new AbortController();
  request.signal.addEventListener("abort", () => upstream.abort(), { once: true });

  const reply: Reply = { text: "", model: null, sources: null };
  const save = chat
    ? saveOnce(
        {
          personId: person.id,
          chat: { id: chat.id, isNew, title: chat.title, privateMode: chat.privateMode },
          // Stored: what was typed, and the files' names and types. File text
          // and image data go to the model and nowhere else.
          user: { content: body.text, attachments: attachmentInfo(attachments) },
        },
        reply,
      )
    : // Incognito: there is nothing to store, and that always succeeds.
      async () => true;

  const { body: stream, finished } = streamEvents(
    answerEvents({
      chat,
      isNew,
      text: body.text,
      attachments,
      webRequested: body.web ?? false,
      requestedModel: body.model,
      system,
      history,
      personRef: personRef(person.id),
      signal: upstream.signal,
      reply,
      save,
      remember: async (facts, forgets) => {
        if (incognito) return 0;
        if (forgets.length > 0) await forgetMatching(person.id, forgets);
        return addMemories(person.id, facts);
      },
    }),
    () => upstream.abort(),
  );

  // The safety net. Normally the turn is saved before the stream ends, and
  // this finds nothing left to do. When the person leaves mid-answer, the
  // platform may drop any work not registered here, so this is what keeps the
  // function alive until the text that did arrive is stored.
  if (!incognito) {
    after(async () => {
      await finished;
      await save();
    });
  }

  return new Response(stream, { headers: NDJSON_HEADERS });
});
