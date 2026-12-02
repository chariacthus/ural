import type { FreeModel } from "@/lib/openrouter";

/*
 * Auto-pick (PLAN.md section 8.2): which free model answers a message.
 *
 * No model call is used for picking. A message is sorted into one of three
 * kinds, and each kind has a preference list. The lists match models by
 * FAMILY NAME, not by exact id, because free models come and go within weeks.
 * Edit the lists below when the free line-up changes; no other code needs to.
 */

export type MessageKind = "vision" | "coding" | "general";

/**
 * Best first. Each entry is tested against the lowercased model id. Free
 * models that match nothing come last, in catalog order.
 */
export const PREFERENCES: Record<MessageKind, RegExp[]> = {
  vision: [],
  coding: [],
  general: [],
};

/** Sorts a message into a kind: an attached image wins, then code, else general. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function classifyMessage(text: string, hasImage: boolean): MessageKind {
  throw new Error("classifyMessage is not implemented yet");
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

/**
 * The primary model plus up to two backups, preferring backups from different
 * authors (free models have one provider each, so same-author backups tend to
 * be busy together). With an empty catalog the answer is the free router.
 * In private mode only models with a zero-data-retention endpoint qualify; if
 * there is none the pick fails with "no-private". A message with an image
 * always goes to vision models, even if the person chose a text-only model.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function pickModels(input: PickInput): ModelPick {
  throw new Error("pickModels is not implemented yet");
}
