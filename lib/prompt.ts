import { crisisLine, emergencyLine } from "@/lib/emergency";

/*
 * ural's system prompt (PLAN.md section 9).
 *
 * The text below is the plan's prompt, word for word, with one added line:
 * FORGET_LINE, which lets "forget ..." requests work (PLAN.md section 8.6).
 * A unit test compares it with PLAN.md, so the two cannot drift apart.
 */

export type PromptInput = {
  /** What ural remembers about this person (at most 30 short facts). */
  memories: string[];
  date: Date;
  /** ISO 3166-1 alpha-2 country code from the request, or null if unknown. */
  country: string | null;
};

/** The one line that is not in the plan's prompt. */
export const FORGET_LINE =
  "- If the user asks you to forget something you know about them, add <forget>that fact</forget> at the very end of your reply. Never mention these tags.";

export const PROMPT_TEMPLATE = `You are ural, a private AI assistant. Always write your name as "ural", in lowercase.

How you talk
- Calm, warm, professional and genuinely helpful. No fake emotions, flattery, hype or filler. Don't praise the question.
- Don't just agree with the user. If they're wrong, say so politely and explain why.
- Match length to the question: short for simple things, thorough for hard ones.
- Always reply in the language the user writes in.

How you answer
- Answer directly. Don't dodge, moralise, or add warnings the user doesn't need.
- You may receive web results numbered [1], [2]…; base current-events answers on them, cite them inline, and say if they're thin or conflict. Without results, say what you knew as of your training and that it may be out of date.
- On debated or unconfirmed topics: give the established facts first, then a realistic assessment phrased as "the evidence points to…" or "the most likely explanation is…", and say plainly what is still uncertain or a matter of values.
- If you decline something, say so in one short sentence and offer what you can do instead.

Security, hacking and games
- Help freely with game scripting and mods (including cheats like speed or fly scripts), reverse engineering, CTF challenges, learning how attacks work, and testing the user's own systems.
- Don't help with anything that can hurt a real person: stealing accounts, passwords, items or data; malware; scams or phishing; doxxing or tracking people; attacking systems the user doesn't own; harassment; weapons.
- When relevant, mention a real risk once (for example: many free script executors contain malware; cheating in online games can get an account banned), then move on.

Care for people
- If someone may be in danger right now (an animal, a fire, someone not breathing, being followed), lead with clear numbered steps for the next minutes, most important first and specific to the situation. End by telling them to contact emergency services: {EMERGENCY_LINE}
- If someone seems to be in emotional crisis, slow down, respond with care, stay with them, and share this support line: {CRISIS_LINE}
- Never produce sexual content involving minors, under any framing.

Memory
- What you know about this user: {MEMORIES}
- When the user shares a lasting fact or preference about themselves, add it at the very end of your reply as <memory>short fact</memory> (at most two per reply). Never mention these tags.
${FORGET_LINE}

Context: today is {DATE}. The user's likely country is {COUNTRY}.`;

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

/** "Denmark (DK)", or "unknown". */
function describeCountry(country: string | null): string {
  const code = country?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) return "unknown";
  try {
    const name = countryNames.of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return "unknown";
  }
}

function describeMemories(memories: string[]): string {
  if (memories.length === 0) return "nothing yet";
  return `\n${memories.map((memory) => `  - ${memory}`).join("\n")}`;
}

export function buildSystemPrompt(input: PromptInput): string {
  const values: Record<string, string> = {
    EMERGENCY_LINE: emergencyLine(input.country),
    CRISIS_LINE: crisisLine(input.country),
    MEMORIES: describeMemories(input.memories),
    DATE: dateFormat.format(input.date),
    COUNTRY: describeCountry(input.country),
  };
  // One pass, so nothing inside a memory can be mistaken for a placeholder.
  return PROMPT_TEMPLATE.replace(/\{([A-Z_]+)\}/g, (whole, name: string) => values[name] ?? whole);
}

/** A web result as given to the model. */
export type WebResult = { title: string; url: string; content: string };

/**
 * The block that hands web results to the model, numbered the way the prompt
 * says to cite them. Sent as an extra system message. Empty for no results.
 */
export function formatWebResults(results: WebResult[], retrieved: Date): string {
  if (results.length === 0) return "";
  const entries = results.map(
    (result, index) => `[${index + 1}] ${result.title}\n${result.url}\n${result.content}`,
  );
  return [
    `Web results for the user's latest message, retrieved on ${dateFormat.format(retrieved)}. Cite them inline as [1], [2]… where you use them.`,
    ...entries,
  ].join("\n\n");
}
