/*
 * When ural searches the web (PLAN.md section 8.3). It decides by itself:
 * a message about something current is searched, and so is a follow-up in a
 * conversation that is already about current things. The web button makes
 * it search for certain. An emergency is never searched: it is answered at
 * once.
 *
 * This file only decides. Writing the query for a message that leans on the
 * conversation ("when is their next game", "ok I did") is lib/search/plan.ts.
 *
 * No server code here, so it can be unit-tested and used anywhere.
 *
 * The lists are plain words and phrases, one list per language, matched as
 * whole words without regard to case. Edit them freely.
 */

const TIME_SENSITIVE: Record<string, string[]> = {
  english: [
    "today", "tonight", "right now", "latest", "currently", "current", "news", "this week",
    "this month", "this year", "yesterday", "tomorrow", "price", "prices", "stock", "score",
    "scores", "who is winning", "who won", "war", "election", "elections", "weather", "forecast",
    "breaking", "update", "updates", "release date", "live", "next game", "next match",
    "next fixture", "next race", "next fight", "next episode", "next season", "this season",
    "this weekend", "upcoming", "fixture", "fixtures", "standings", "league table", "kickoff",
    "kick-off", "lineup", "line-up", "transfer news", "exchange rate", "recently", "so far this",
    "trending", "opening hours", "open now",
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
  // "when is the next one", "when do they play", "what time does it start"
  /\b(?:when|what time)\b[^.?!]{0,60}\b(?:next|play|plays|playing|game|match|start|starts|open|opens|close|closes|released?|come out|comes out|coming out|launch|launches|air|airs)\b/i,
  /\b(?:hvornår|hvad tid)\b[^.?!]{0,60}\b(?:næste|spiller|kamp|kampen|starter|åbner|lukker|udkommer|kommer)\b/i,
  // A question that is about now and little else: "now?", "and now?", "now in 2026?"
  /\bnow\s*\?\s*$/i,
  /^\s*(?:and\s+|but\s+|so\s+)?(?:right\s+)?now\b[^.!]{0,40}\?\s*$/i,
  /\bnu\s*\?\s*$/i,
];

/** This year or the next, written out: "in 2026", "the 2027 season". */
function mentionsThisYear(text: string, today: Date): boolean {
  const year = today.getUTCFullYear();
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${year}|${year + 1})(?![\\p{L}\\p{N}])`, "u").test(text);
}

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
export function looksTimeSensitive(text: string, today: Date = new Date()): boolean {
  return (
    timeSensitive.test(text) ||
    NOW_QUESTIONS.some((pattern) => pattern.test(text)) ||
    mentionsThisYear(text, today)
  );
}

/** Could someone be in danger right now? */
export function looksLikeEmergency(text: string): boolean {
  return emergency.test(text);
}

/** A turn of the conversation so far. */
export type Turn = { role: "user" | "assistant"; content: string };

/*
 * Words that point back into the conversation. A message with one of them,
 * or a very short one, cannot be searched as it stands: "when is their next
 * game" finds nothing useful until "their" is a name.
 */
const POINTS_BACK: Record<string, string[]> = {
  english: [
    "it", "its", "they", "their", "theirs", "them", "he", "his", "him", "she", "her", "hers",
    "that", "this", "those", "these", "same", "again", "instead", "else", "other", "others",
  ],
  // Danish "den", "det", "de" and "der" are also articles, so they say nothing.
  danish: ["dem", "deres", "han", "hans", "ham", "hun", "hendes", "hende", "samme", "igen"],
};

/** Thanks, praise, laughter, goodbye: nothing to look up. */
const SMALL_TALK: Record<string, string[]> = {
  english: [
    "thanks", "thank you", "thx", "ty", "cheers", "cool", "nice", "great", "awesome", "perfect",
    "good", "wow", "lol", "lmao", "haha", "hahaha", "bye", "goodbye", "got it", "i see",
    "good night", "good morning", "hi", "hello", "hey", "bro", "man", "dude", "a lot", "so much",
    "very", "much", "you", "that's", "thats",
  ],
  danish: ["tak", "mange tak", "fedt", "super", "godt", "perfekt", "haha", "farvel", "hej", "godnat"],
};

const pointsBack = wholeWords(POINTS_BACK);
const smallTalkWords = wholeWords(SMALL_TALK);

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}'’-]+/gu) ?? [];

/** "this week" and "that time" point at the calendar, not at the conversation. */
const CALENDAR_PHRASES =
  /\b(?:this|that)\s+(?:week|weekend|month|year|season|morning|afternoon|evening|summer|winter|spring|autumn|time)\b/gi;

/** Can the message only be understood through what was said before it? */
export function leansOnConversation(text: string): boolean {
  return wordsIn(text).length <= 3 || pointsBack.test(text.replace(CALENDAR_PHRASES, " "));
}

/** Is the whole message thanks, praise or a greeting? */
export function isSmallTalk(text: string): boolean {
  const words = wordsIn(text);
  if (words.length === 0 || words.length > 5) return false;
  const rest = text.replace(new RegExp(smallTalkWords.source, "giu"), " ");
  return wordsIn(rest).length === 0;
}

/** Was the exchange just before this message about something on the web? */
function conversationIsOnTheWeb(history: Turn[]): boolean {
  const lastQuestion = history.findLast((turn) => turn.role === "user");
  const lastAnswer = history.findLast((turn) => turn.role === "assistant");
  // An answer built on web results cites them as [1], [2].
  return (
    (lastQuestion !== undefined && looksTimeSensitive(lastQuestion.content)) ||
    (lastAnswer !== undefined && /\[\d{1,2}\]/.test(lastAnswer.content))
  );
}

export type SearchQuestion = {
  text: string;
  /** The person pressed the web button for this message. */
  webRequested: boolean;
  /** Earlier turns of the chat, oldest first. */
  history: Turn[];
  /** A private-mode chat: nothing is searched unless the person asks for it. */
  privateMode?: boolean;
};

/**
 * Whether the web is searched for a message.
 *
 *   "no"     it is not
 *   "yes"    it is: the person asked for it, or the message is about something current
 *   "maybe"  the conversation is about something current and this may be a
 *            follow-up to it: whoever writes the query decides
 */
export type SearchNeed = "no" | "yes" | "maybe";

export function searchNeed(question: SearchQuestion): SearchNeed {
  const { text, history } = question;
  if (!text.trim() || looksLikeEmergency(text)) return "no";
  if (question.webRequested) return "yes";
  if (question.privateMode) return "no";
  if (looksTimeSensitive(text)) return "yes";
  if (history.length > 0 && !isSmallTalk(text) && conversationIsOnTheWeb(history)) return "maybe";
  return "no";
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

/**
 * A query for a message that leans on the conversation, made without a
 * model: the person's last question that stands on its own, then the
 * message. Used when the query could not be written properly.
 */
export function fallbackQuery(text: string, history: Turn[]): string {
  const parts = [text];
  const questions = history.filter((turn) => turn.role === "user" && turn.content.trim());
  for (let index = questions.length - 1; index >= 0 && parts.length < 3; index--) {
    const earlier = questions[index].content;
    if (isSmallTalk(earlier)) continue;
    parts.unshift(earlier);
    if (!leansOnConversation(earlier)) break;
  }
  return searchQuery(parts.join(" "));
}
