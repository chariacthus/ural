/*
 * ural's system prompt (PLAN.md section 9). This is the baseline; the full
 * prompt with memory and emergency numbers arrives with milestone 3.
 */

export type PromptInput = {
  /** What ural remembers about this person (at most 30 short facts). */
  memories: string[];
  date: Date;
  /** ISO 3166-1 alpha-2 country code from the request, or null if unknown. */
  country: string | null;
};

export function buildSystemPrompt(input: PromptInput): string {
  const today = input.date.toISOString().slice(0, 10);
  return [
    'You are ural, a private AI assistant. Always write your name as "ural", in lowercase.',
    "Be calm, direct and genuinely helpful. Always reply in the language the user writes in.",
    `Context: today is ${today}.`,
  ].join("\n");
}
