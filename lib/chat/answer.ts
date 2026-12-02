import "server-only";
import { createTagStripper } from "@/lib/memory/tags";
import { classifyMessage, pickModels } from "@/lib/models";
import { getDailyUsage, getFreeModels, knownDailyUsage, streamCompletion } from "@/lib/openrouter";
import { formatNoWebResults, formatWebResults, SEARCH_INVITE } from "@/lib/prompt";
import { toSources, webSearch, webSearchAvailable } from "@/lib/search/tavily";
import { readPlan, writeSearchQuery } from "@/lib/search/plan";
import {
  fallbackQuery,
  leansOnConversation,
  looksLikeEmergency,
  searchNeed,
  searchQuery,
} from "@/lib/search/trigger";
import type { Attachment, ChatErrorCode, ChatSummary, StreamEvent } from "./contract";
import { logChatFailure } from "./log";
import { buildModelMessages } from "./model-messages";
import type { Reply } from "./save-once";
import type { HistoryTurn } from "./store";

/*
 * Answering one message (PLAN.md section 8.1, steps 4 to 8), as the sequence
 * of events the browser receives: `start`, perhaps `searching` and `sources`,
 * a `delta` for each piece of text, then exactly one `done` or `error`.
 */

export type AnswerInput = {
  /** Null for an incognito chat. */
  chat: ChatSummary | null;
  isNew: boolean;
  /** What the person typed and attached. */
  text: string;
  attachments: Attachment[];
  /** The person pressed the "web" chip: search for certain. */
  webRequested: boolean;
  /** The model chip, if the person chose a model themselves. */
  requestedModel: string | undefined;
  /** The system prompt, already filled in for this person. */
  system: string;
  /** Earlier turns of the chat, oldest first. */
  history: HistoryTurn[];
  personRef: string;
  /** Aborts when nobody is listening any more. */
  signal: AbortSignal;
  /** Filled in here as the answer arrives; the caller keeps it to save what there is. */
  reply: Reply;
  /** Stores the turn with the reply so far; false if it could not be stored. */
  save: () => Promise<boolean>;
  /** Stores what the reply asked to remember and forget; returns how many memories were added. */
  remember: (memories: string[], forgets: string[]) => Promise<number>;
};

function failed(code: ChatErrorCode, resetsAt?: string): StreamEvent {
  return resetsAt ? { type: "error", code, resetsAt } : { type: "error", code };
}

/** Why there is no answer. For the daily limit the browser also wants to know when it lifts. */
async function noAnswer(code: ChatErrorCode): Promise<StreamEvent> {
  if (code !== "limit") return failed(code);
  // The counter read before asking was still under the limit, so it is stale.
  const usage = await getDailyUsage({ fresh: true });
  return failed(code, usage?.resetsAt);
}

/** Everything after `start`. Its last event is always the final one. */
async function* answer(input: AnswerInput): AsyncGenerator<StreamEvent, void> {
  const { chat, reply, text, attachments } = input;
  const privateMode = chat?.privateMode ?? false;

  // The counter as last read, without asking OpenRouter again: that would
  // delay every answer. If it is out of date, OpenRouter itself refuses.
  const usage = knownDailyUsage();
  if (usage && usage.used >= usage.limit) {
    yield failed("limit", usage.resetsAt);
    return;
  }

  const hasImage = attachments.some((attachment) => attachment.kind === "image");
  const kind = classifyMessage(text, hasImage);
  const catalog = await getFreeModels();
  const pick = pickModels({ kind, catalog, requested: input.requestedModel, privateMode });
  if (!pick.ok) {
    yield failed(pick.problem);
    return;
  }
  const models = pick.models;

  // The web (PLAN.md section 8.3). ural decides by itself, in two ways.
  // First, here: a message that is plainly about something current is
  // searched before the model is asked. Never for an emergency, which is
  // answered at once.
  let web = "";
  let searched = false;
  const need = searchNeed({ text, webRequested: input.webRequested, history: input.history, privateMode });
  if (need !== "no") {
    let announced = false;
    let query: string | null;
    if (need === "yes" && !(input.history.length > 0 && leansOnConversation(text))) {
      // The message says what it is about: it is the query.
      query = searchQuery(text);
    } else {
      // "When is their next game", "ok I did", or any follow-up in a
      // conversation about current things: the query has to come from the
      // conversation. A fast model writes it, or says that none is needed.
      if (need === "yes") {
        announced = true;
        yield { type: "searching" };
      }
      const fast = pickModels({ kind: "general", catalog, requested: undefined, privateMode });
      const plan = await writeSearchQuery({
        text,
        history: input.history,
        mustSearch: need === "yes",
        today: new Date(),
        models: fast.ok ? fast.models : models,
        privateMode,
        personRef: input.personRef,
        signal: input.signal,
      });
      if (plan.kind === "query") query = plan.query;
      // Asked for, so it happens: with the best query that needs no model.
      else if (need === "yes") query = fallbackQuery(text, input.history);
      else query = null;
    }

    if (query !== null && !input.signal.aborted) {
      if (!announced) yield { type: "searching" };
      const results = await webSearch(query, input.signal);
      searched = true;
      if (results.length > 0) {
        reply.sources = toSources(results);
        web = formatWebResults(results, new Date(), query);
        yield { type: "sources", sources: reply.sources };
      }
    }
  }

  // Second, by the model: when nothing was searched, it is told how to ask
  // for a search (SEARCH_INVITE). It knows from the whole conversation
  // whether it needs the web, which no list of words can tell. Not in
  // private mode, where only the web button searches.
  const mayAsk =
    !searched && !privateMode && webSearchAvailable() && text.trim() !== "" && !looksLikeEmergency(text);

  // If the stream stops without saying why (the browser went away), there is
  // neither an `end` nor an `error`, and these keep their starting values.
  let complete = false;
  let failure: ChatErrorCode = "unknown";

  // Text of a second round starts on a line of its own.
  let gap = "";
  const show = (shown: string): StreamEvent[] => {
    if (!shown) return [];
    const piece = reply.text ? gap + shown : shown;
    gap = "";
    reply.text += piece;
    return [{ type: "delta", text: piece }];
  };

  /**
   * One request to the models. <memory>, <forget> and <search> tags are
   * taken out of the text as it streams. Returns the search the reply asked
   * for, if it may ask for one.
   */
  const memories: string[] = [];
  const forgets: string[] = [];
  async function* round(extra: string, mayAskNow: boolean): AsyncGenerator<StreamEvent, string | null> {
    const tags = createTagStripper({ endAtSearch: mayAskNow });
    const stop = new AbortController();
    const completion = streamCompletion({
      models,
      messages: buildModelMessages({ system: input.system, web: extra, history: input.history, text, attachments }),
      privateMode,
      // Code is worth a model's silent thinking; everything else should start at once.
      thinking: kind === "coding",
      personRef: input.personRef,
      signal: AbortSignal.any([input.signal, stop.signal]),
    });
    let asked: string | null = null;
    let cut = false;
    try {
      for await (const event of completion) {
        if (event.type === "text") {
          yield* show(tags.push(event.text));
          // The query is all that is wanted of this reply: stop listening.
          if (mayAskNow && tags.search() !== null) {
            cut = true;
            break;
          }
        } else if (event.type === "end") {
          reply.model = event.model;
          complete = event.complete;
        } else {
          failure = event.code;
        }
      }
    } finally {
      stop.abort();
    }
    // Whatever followed the request in the same piece of text is dropped with it.
    if (!cut) yield* show(tags.flush());
    if (mayAskNow) asked = tags.search();
    if (asked === null) {
      memories.push(...tags.memories());
      forgets.push(...tags.forgets());
    }
    return asked;
  }

  const asked = yield* round(mayAsk ? SEARCH_INVITE : web, mayAsk);
  if (asked !== null && !input.signal.aborted) {
    // The model asked for the web. Search, then ask it again with the results.
    yield { type: "searching" };
    const plan = readPlan(asked);
    const query = plan.kind === "query" ? plan.query : fallbackQuery(text, input.history);
    const results = await webSearch(query, input.signal);
    if (results.length > 0) {
      reply.sources = toSources(results);
      yield { type: "sources", sources: reply.sources };
    }
    gap = "\n\n";
    complete = false;
    failure = "unknown";
    yield* round(results.length > 0 ? formatWebResults(results, new Date(), query) : formatNoWebResults(query), false);
  }

  if (!reply.text) {
    yield await noAnswer(failure);
    return;
  }

  // Whatever text arrived is kept, even from an answer that broke off. It is
  // saved before `done` goes out, so the person's next message already finds it.
  if (!(await input.save())) {
    yield failed("unknown");
    return;
  }

  let remembered = 0;
  try {
    remembered = await input.remember(memories, forgets);
  } catch (error) {
    // The answer itself is safe; a memory that could not be stored is not worth failing it.
    logChatFailure("remembering", error);
  }
  yield { type: "done", model: reply.model, complete, memories: remembered };
}

/** The events of one answer. Never throws: an unexpected failure becomes an `error` event. */
export async function* answerEvents(input: AnswerInput): AsyncGenerator<StreamEvent, void> {
  yield { type: "start", chat: input.chat, isNew: input.isNew };
  try {
    yield* answer(input);
  } catch (error) {
    // `answer` ends with its final event, so none has gone out yet.
    logChatFailure("answering", error);
    yield failed("unknown");
  }
}
