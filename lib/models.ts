import type { FreeModel } from "@/lib/openrouter";
import { FREE_ROUTER, MAX_MODELS } from "@/lib/openrouter/free";

/*
 * Auto-pick (PLAN.md section 8.2): which free model answers a message.
 *
 * No model call is used for picking. A message is sorted into one of three
 * kinds, and each kind has a preference list. The lists match models by
 * FAMILY NAME, not by exact id, because free models come and go within weeks.
 * Edit the lists below when the free line-up changes; no other code needs to.
 */

export type MessageKind = "vision" | "coding" | "general";

/*
 * HOW TO EDIT THESE LISTS
 *
 * Each list is one kind of message. Each entry is one model family, written
 * as a pattern that is tested against the lowercased model id, for example
 * "nvidia/nemotron-3.5-super-vl:free". The first entry is the favourite.
 *
 * - A model's rank is the first entry it matches, so put the narrow pattern
 *   before the broad one: /gemma.*31b/ before /gemma/.
 * - Match the family ("nemotron.*super"), not the version or the date, so the
 *   entry keeps working when the next version replaces this one.
 * - A model that matches nothing is still used, after all the listed ones, in
 *   the order of OpenRouter's catalog (most used this week first). A new free
 *   model therefore works without an edit here; list it to move it up.
 * - An entry that matches no current model does no harm.
 * - Write plain patterns without flags: the id is already lowercase.
 * - The vision list only ever sees models that accept images.
 *
 * The current order comes from the catalog's benchmark figures and model
 * descriptions on 2026-12-01. No model was test-run for it, so reorder freely
 * once real answers show which ones are better.
 */

/**
 * Best first. Each entry is tested against the lowercased model id. Free
 * models that match nothing come last, in catalog order.
 */
export const PREFERENCES: Record<MessageKind, RegExp[]> = {
  vision: [/nemotron.*super/, /gemma.*31b/, /gemma/, /nemotron.*omni/],
  coding: [
    /nemotron.*super/,
    /nemotron.*ultra/,
    /ernie/,
    /flint/,
    /nemotron.*lightning/,
    /gemma.*31b/,
    /gemma/,
    /lfm/,
  ],
  general: [
    /nemotron.*super/,
    /nemotron.*ultra/,
    /ernie/,
    /gemma.*31b/,
    /gemma/,
    /nemotron.*lightning/,
    /nemotron.*omni/,
    /flint/,
    /lfm/,
  ],
};

/**
 * Words that mean the message is about code (PLAN.md section 8.2). Matched as
 * whole words, so "description" is not "script" and "access" is not "css".
 * That is also why "javascript" and "typescript" are spelled out.
 */
const CODE_WORDS =
  /\b(?:errors?|stack\s?traces?|tracebacks?|functions?|scripts?|scripting|lua|luau|roblox|python|js|javascript|typescript|html|css|sql)\b/i;

/** Things that are written in code and hardly ever in prose. */
const CODE_SIGNALS: RegExp[] = [
  /```/, // a code fence
  /[;{}]\s*$/m, // a line that ends like a statement or a block
  /=>|===|!==|&&|\|\||\+=|::/, // operators
  /<\/[a-z][\w-]*>|\/>/i, // a closing HTML or XML tag
  /\w\(\)|\w\(["'`]/, // a call: main() or print("...")
  /^\s*(?:const|let|var|local)\s+[\w$]+\s*=/m, // a variable being declared
  /\b[A-Z]\w*(?:Error|Exception)\b/, // TypeError, NullPointerException
];

/** Sorts a message into a kind: an attached image wins, then code, else general. */
export function classifyMessage(text: string, hasImage: boolean): MessageKind {
  if (hasImage) return "vision";
  if (CODE_WORDS.test(text) || CODE_SIGNALS.some((signal) => signal.test(text))) return "coding";
  return "general";
}

export type ModelPick =
  | { ok: true; kind: MessageKind; models: string[] }
  | { ok: false; problem: "no-private" };

export type PickInput = {
  kind: MessageKind;
  /** From getFreeModels(). May be empty if the catalog could not be loaded. */
  catalog: FreeModel[];
  /** The person's choice from the model chip; "auto", null or an unknown id mean auto. */
  requested?: string | null;
  privateMode: boolean;
};

/** A model's place in a preference list; models that match nothing share last place. */
function rankOf(model: FreeModel, preferences: RegExp[]): number {
  const id = model.id.toLowerCase();
  const index = preferences.findIndex((family) => family.test(id));
  return index === -1 ? preferences.length : index;
}

/**
 * The primary model plus up to two backups, preferring backups from different
 * authors (free models have one provider each, so same-author backups tend to
 * be busy together). With an empty catalog the answer is the free router.
 * In private mode only models with a zero-data-retention endpoint qualify; if
 * there is none the pick fails with "no-private". A message with an image
 * always goes to vision models, even if the person chose a text-only model.
 */
export function pickModels(input: PickInput): ModelPick {
  const { kind, privateMode } = input;
  const usable = input.catalog.filter(
    (model) => (kind !== "vision" || model.vision) && (!privateMode || model.zdr),
  );

  if (usable.length === 0) {
    // The router decides where a message goes, so it cannot promise privacy.
    if (privateMode) return { ok: false, problem: "no-private" };
    return { ok: true, kind, models: [FREE_ROUTER] };
  }

  // The person chose a model that has no private provider: say so, rather
  // than quietly answering with a different model (PLAN.md section 8.8).
  const asked = input.catalog.find((model) => model.id === input.requested);
  if (privateMode && asked && !asked.zdr) return { ok: false, problem: "no-private" };

  // Array.sort is stable: models of equal rank stay in catalog order.
  const preferences = PREFERENCES[kind];
  const ranked = [...usable].sort((a, b) => rankOf(a, preferences) - rankOf(b, preferences));

  const primary = ranked.find((model) => model.id === input.requested) ?? ranked[0];
  const chosen = [primary];
  const add = (model: FreeModel) => {
    const taken = chosen.some((other) => other.id === model.id);
    if (!taken && chosen.length < MAX_MODELS) chosen.push(model);
  };

  // Backups from authors not yet chosen first, then whoever ranks next.
  for (const model of ranked) {
    if (!chosen.some((other) => other.author === model.author)) add(model);
  }
  for (const model of ranked) add(model);

  return { ok: true, kind, models: chosen.map((model) => model.id) };
}
