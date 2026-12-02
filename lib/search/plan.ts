import "server-only";
import { streamCompletion, type ModelMessage } from "@/lib/openrouter";
import { formatDate } from "@/lib/prompt";
import { searchQuery, type Turn } from "./trigger";

/*
 * Writing the search query for a message that leans on the conversation
 * (PLAN.md section 8.3). "When is their next game" or "ok I did" finds
 * nothing useful as it stands, so a fast model is asked for the query the
 * person means, given the end of the conversation.
 *
 * It is one short extra request, made only for such messages. If it fails or
 * takes too long, the caller falls back to a query made without a model.
 */

/** The first words of the instructions. The test stand-in knows a query request by them. */
export const PLAN_MARK = "You write web search queries.";

/** How much of the conversation the query is written from. */
const TURNS = 6;
const QUESTION_CHARS = 600;
const ANSWER_CHARS = 400;

/** Longer than this is not a search query but a model that started chatting. */
const MAX_QUERY_WORDS = 24;
const MAX_ANSWER_CHARS = 400;
const TIMEOUT_MS = 6_000;

export type Plan =
  | { kind: "query"; query: string }
  /** Nothing on the web is needed for this message. */
  | { kind: "none" }
  /** No usable answer: the model failed, was too slow, or wrote something else. */
  | { kind: "failed" };

export type PlanQuestion = {
  /** What the person typed. */
  text: string;
  /** Earlier turns of the chat, oldest first. */
  history: Turn[];
  /** The search happens whatever the answer: "no search needed" is not offered. */
  mustSearch: boolean;
  today: Date;
};

const clip = (text: string, max: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
};

export function planMessages(question: PlanQuestion): ModelMessage[] {
  const rules = [
    "Reply with the query alone on one line: no quotes, no explanation, nothing else.",
    'The query must stand on its own: replace words like "it", "they", "their" or "that" with the names they refer to in the conversation.',
    'If the latest message only makes sense through the conversation (for example "can\'t you do that", "ok I did", "and tomorrow?"), write the query for what the user was asking for.',
    `Keep it short and in the user's language. Add the month or the year when the question is about something current. Today is ${formatDate(question.today)}.`,
  ];
  if (!question.mustSearch) {
    rules.push(
      "If answering the latest message needs nothing from the web (small talk, opinions, writing, maths, code, knowledge that does not change), reply with exactly: NONE",
    );
  }

  const turns = question.history
    .filter((turn) => turn.content.trim())
    .slice(-TURNS)
    .map((turn) =>
      turn.role === "user"
        ? `User: ${clip(turn.content, QUESTION_CHARS)}`
        : `Assistant: ${clip(turn.content, ANSWER_CHARS)}`,
    );

  return [
    {
      role: "system",
      content: `${PLAN_MARK} You are given the end of a conversation between a user and an assistant, then the user's latest message. Write the one web search query that finds what the user wants now.\n\n${rules.map((rule) => `- ${rule}`).join("\n")}`,
    },
    {
      role: "user",
      content: `Conversation so far:\n${turns.join("\n") || "(nothing yet)"}\n\nLatest message from the user:\n${clip(question.text, QUESTION_CHARS)}`,
    },
  ];
}

/** What the model's answer means. */
export function readPlan(answer: string): Plan {
  const line =
    answer
      .split("\n")
      .map((part) => part.trim())
      .find(Boolean) ?? "";
  const query = line
    .replace(/^(?:web\s+)?(?:search\s+)?query\s*[:\-]\s*/i, "")
    .replace(/^["'`“”‘’«»*\s]+|["'`“”‘’«»*.\s]+$/g, "");
  if (!query) return { kind: "failed" };
  if (/^none\b/i.test(query)) return { kind: "none" };
  if (query.split(/\s+/).length > MAX_QUERY_WORDS) return { kind: "failed" };
  return { kind: "query", query: searchQuery(query) };
}

export type PlanRequest = PlanQuestion & {
  /** Free model ids, fastest first. */
  models: string[];
  privateMode: boolean;
  personRef: string;
  signal: AbortSignal;
};

/** Asks a model for the query. Never throws. */
export async function writeSearchQuery(request: PlanRequest): Promise<Plan> {
  const stop = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    stop.abort();
  }, TIMEOUT_MS);
  let answer = "";
  try {
    const completion = streamCompletion({
      models: request.models,
      messages: planMessages(request),
      privateMode: request.privateMode,
      thinking: false,
      personRef: request.personRef,
      signal: AbortSignal.any([request.signal, stop.signal]),
    });
    for await (const event of completion) {
      if (event.type === "error") return { kind: "failed" };
      if (event.type === "text") {
        answer += event.text;
        // A query is one short line. Anything long is not one: stop listening.
        if (answer.length > MAX_ANSWER_CHARS) return { kind: "failed" };
      }
    }
  } catch {
    return { kind: "failed" };
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
  // Cut off by the time limit, or nobody is listening any more: half a query is worse than none.
  if (timedOut || request.signal.aborted) return { kind: "failed" };
  return readPlan(answer);
}
