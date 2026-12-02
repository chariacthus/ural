/**
 * Logs that a step of answering a chat message failed. Only the step and the
 * error's name and code are written: an error's message can quote what was
 * being stored or sent, and message contents never go to the logs.
 */
export function logChatFailure(step: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  const code = (error as { code?: unknown } | null)?.code;
  console.error(
    `[ural] POST /api/chat failed while ${step}: ${name}${typeof code === "string" ? ` (${code})` : ""}`,
  );
}
