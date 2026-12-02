import "server-only";
import { logChatFailure } from "./log";
import type { Source } from "./contract";
import { saveTurn, type Turn } from "./store";

/** The answer while it is being streamed: text is added to it as it arrives. */
export type Reply = {
  text: string;
  /** The model that answered; known only once it has finished. */
  model: string | null;
  /** The web results the answer was given, if it used the web. */
  sources: Source[] | null;
};

/**
 * Makes the function that stores a turn together with its answer.
 *
 * Two places call that function: the stream, right before it tells the
 * browser that the answer is done, and the safety net that runs once the
 * response has ended. The first call does the work and every later call gets
 * its result, so a turn is never stored twice.
 *
 * The result is true if the turn is in the database. An answer without any
 * text is not stored. A save that fails is logged and not tried again: the
 * first attempt may have got halfway, and a second would store the messages
 * twice.
 */
export function saveOnce(turn: Omit<Turn, "assistant">, reply: Reply): () => Promise<boolean> {
  let result: Promise<boolean> | undefined;

  async function save(): Promise<boolean> {
    if (!reply.text) return false;
    try {
      await saveTurn({
        ...turn,
        assistant: { content: reply.text, model: reply.model, sources: reply.sources },
      });
      return true;
    } catch (error) {
      logChatFailure("saving the turn", error);
      return false;
    }
  }

  return () => (result ??= save());
}
