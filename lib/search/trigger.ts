/*
 * When the web would help (PLAN.md section 8.3): when a message asks about
 * something current. ural does not search on its own: the browser uses this
 * to ask the person whether to turn web search on for the message. And when
 * the web must wait: an emergency is answered at once.
 *
 * This file runs in the browser too, so it must stay free of server code.
 *
 * The lists are plain words and phrases, one list per language, matched as
 * whole words without regard to case. Edit them freely.
 */

const TIME_SENSITIVE: Record<string, string[]> = {
  english: [
    "today", "tonight", "right now", "latest", "currently", "current", "news", "this week",
    "this month", "this year", "yesterday", "tomorrow", "price", "prices", "stock", "score",
    "scores", "who is winning", "who won", "war", "election", "elections", "weather", "forecast",
    "breaking", "update", "updates", "release date", "live",
  ],
  danish: [
    "i dag", "i aften", "lige nu", "seneste", "nyeste", "nyheder", "nyt om", "aktuelt", "aktuelle",
    "denne uge", "i denne uge", "i år", "i går", "i morgen", "pris", "prisen", "priser", "kurs",
    "stilling", "stillingen", "hvem vinder", "hvem vandt", "krig", "krigen", "valg", "valget",
    "vejret", "vejrudsigt",
  ],
  german: [
    "heute", "aktuell", "aktuelle", "neueste", "nachrichten", "diese woche", "dieses jahr",
    "gestern", "morgen", "preis", "preise", "spielstand", "wer gewinnt", "krieg", "wahl", "wetter",
  ],
  swedish: [
    "idag", "i dag", "just nu", "senaste", "nyheter", "den här veckan", "i år", "igår", "pris",
    "priset", "ställning", "vem vinner", "krig", "kriget", "val", "valet", "vädret",
  ],
  norwegian: [
    "i dag", "akkurat nå", "siste", "nyheter", "denne uken", "i år", "i går", "pris", "prisen",
    "stilling", "hvem vinner", "krig", "krigen", "valg", "valget", "været",
  ],
  spanish: [
    "hoy", "ahora mismo", "último", "última", "últimas", "noticias", "esta semana", "este año",
    "ayer", "mañana", "precio", "precios", "marcador", "quién gana", "guerra", "elección",
    "elecciones", "clima", "tiempo hoy",
  ],
  french: [
    "aujourd'hui", "en ce moment", "dernier", "dernière", "dernières", "actualité", "actualités",
    "cette semaine", "cette année", "hier", "demain", "prix", "score", "qui gagne", "guerre",
    "élection", "élections", "météo",
  ],
};

/** "now" and Danish "nu" are everywhere in ordinary speech, so they only count next to a question about the present. */
const NOW_QUESTIONS = [
  /\b(?:what|who|where|how|is|are)\b[^.?!]{0,60}\bnow\b/i,
  /\b(?:hvad|hvem|hvor|hvordan|er)\b[^.?!]{0,60}\bnu\b/i,
];

const EMERGENCY: Record<string, string[]> = {
  english: [
    "not breathing", "isn't breathing", "can't breathe", "cannot breathe", "stopped breathing",
    "choking", "unconscious", "passed out", "won't wake up", "bleeding heavily", "bleeding a lot",
    "won't stop bleeding", "heart attack", "chest pain", "stroke", "overdose", "overdosed",
    "poisoned", "swallowed", "drowning", "on fire", "there's a fire", "there is a fire",
    "house is burning", "smell gas", "gas leak", "being followed", "following me", "someone is in my house",
    "breaking in", "break-in", "attacking me", "attacked by", "in front of me", "chasing me",
    "bitten by", "bit me", "snake bite", "seizure", "anaphylaxis", "allergic reaction",
    "kill myself", "end my life", "suicide", "emergency", "help me now",
  ],
  danish: [
    "trækker ikke vejret", "kan ikke få vejret", "ånder ikke", "bevidstløs", "besvimet",
    "vil ikke vågne", "bløder meget", "bløder voldsomt", "hjerteanfald", "hjertestop",
    "brystsmerter", "blodprop", "slagtilfælde", "overdosis", "forgiftet", "drukner", "brænder",
    "det brænder", "ild i", "lugter af gas", "gasudslip", "bliver forfulgt", "følger efter mig",
    "nogen i mit hus", "indbrud", "angriber mig", "foran mig", "jagter mig", "bidt af", "krampeanfald",
    "allergisk reaktion", "tage mit eget liv", "selvmord", "nødsituation", "hjælp mig nu",
  ],
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One pattern for a list: any entry as whole words (letters of any alphabet count as word characters). */
function wholeWords(lists: Record<string, string[]>): RegExp {
  const entries = [...new Set(Object.values(lists).flat())].sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${entries.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

const timeSensitive = wholeWords(TIME_SENSITIVE);
const emergency = wholeWords(EMERGENCY);

/** Does the message ask about something that changes from day to day? */
export function looksTimeSensitive(text: string): boolean {
  return timeSensitive.test(text) || NOW_QUESTIONS.some((pattern) => pattern.test(text));
}

/** Could someone be in danger right now? */
export function looksLikeEmergency(text: string): boolean {
  return emergency.test(text);
}

export type SearchQuestion = {
  text: string;
  /** The person turned web search on for this message. */
  webRequested: boolean;
};

/** Whether the server searches: only on request, and never for an emergency. */
export function shouldSearch(question: SearchQuestion): boolean {
  if (!question.webRequested || !question.text.trim()) return false;
  return !looksLikeEmergency(question.text);
}

/** Whether the browser should ask the person to turn web search on for this message. */
export function shouldOfferSearch(text: string): boolean {
  return text.trim().length > 0 && !looksLikeEmergency(text) && looksTimeSensitive(text);
}

/** Tavily's documented limit is 1,500 characters; stay well inside it. */
const MAX_QUERY_CHARS = 400;

/** The search query for a message: its text on one line, cut at a word. */
export function searchQuery(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= MAX_QUERY_CHARS) return line;
  const cut = line.slice(0, MAX_QUERY_CHARS);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > MAX_QUERY_CHARS / 2 ? cut.slice(0, lastSpace) : cut).trim();
}
