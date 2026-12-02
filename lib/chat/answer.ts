import "server-only";
import { classifyMessage, pickModels } from "@/lib/models";
import {
  getDailyUsage,
  getFreeModels,
  streamCompletion,
  type ModelMessage,
} from "@/lib/openrouter";
import type { ChatErrorCode, ChatSummary, StreamEvent } from "./contract";
import { logChatFailure } from "./log";
import type { Reply } from "./save-once";

/*
 * Answering one message (PLAN.md section 8.1, steps 4 to 8), as the sequence
 * of events the browser receives: `start`, a `delta` for each piece of text,
 * then exactly one `done` or `error`.
 */

export type AnswerInput = {
  chat: ChatSummary;
  isNew: boolean;
  /** What the person typed, and whether an image came with it: they decide the kind of model. */
  text: string;
  hasImage: boolean;
  /** The model chip, if the person chose a model themselves. */
  requestedModel: string | undefined;
  messages: ModelMessage[];
  personRef: string;
  /** Aborts when nobody is listening any more. */
  signal: AbortSignal;
  /** Filled in here as the answer arrives; the caller keeps it to save what there is. */
  reply: Reply;
  /** Stores the turn with the reply so far; false if it could not be stored. */
  save: () => Promise<boolean>;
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
  const { chat, reply } = input;

  const usage = await getDailyUsage();
  if (usage && usage.used >= usage.limit) {
    yield failed("limit", usage.resetsAt);
    return;
  }

  const pick = pickModels({
    kind: classifyMessage(input.text, input.hasImage),
    catalog: await getFreeModels(),
    requested: input.requestedModel,
    privateMode: chat.privateMode,
  });
  if (!pick.ok) {
    yield failed(pick.problem);
    return;
  }

  // If the stream stops without saying why (the browser went away), there is
  // neither an `end` nor an `error`, and these keep their starting values.
  let complete = false;
  let failure: ChatErrorCode = "unknown";

  const completion = streamCompletion({
    models: pick.models,
    messages: input.messages,
    privateMode: chat.privateMode,
    personRef: input.personRef,
    signal: input.signal,
  });
  for await (const event of completion) {
    if (event.type === "text") {
      reply.text += event.text;
      yield { type: "delta", text: event.text };
    } else if (event.type === "end") {
      reply.model = event.model;
      complete = event.complete;
    } else {
      failure = event.code;
    }
  }

  if (!reply.text) {
    yield await noAnswer(failure);
    return;
  }

  // Whatever text arrived is kept, even from an answer that broke off. It is
  // saved before `done` goes out, so the person's next message already finds it.
  // Milestone 3 reports here how many memories the answer added.
  yield (await input.save())
    ? { type: "done", model: reply.model, complete, memories: 0 }
    : failed("unknown");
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
