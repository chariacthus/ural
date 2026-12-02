import "server-only";
import { z } from "zod";
import { getJson } from "./http";
import type { FreeModel } from "./types";

/*
 * The free model catalog (PLAN.md section 8.2), kept in this server
 * instance's memory. Free models come and go within weeks, so the list is
 * always read from OpenRouter and never written down in code.
 */

const FRESH_MS = 6 * 60 * 60 * 1000;

/**
 * After a load that failed, wholly or in part, wait this long before asking
 * again. Without it every message would wait on OpenRouter's model list
 * whenever that list is slow or down.
 */
const RETRY_MS = 60 * 1000;

const CHAT_ENDPOINT = "/api/v1/chat/completions";

/** The fields of a catalog entry that are read. Prices are strings of US dollars per token. */
const CatalogModel = z.object({
  id: z.string(),
  name: z.string(),
  context_length: z.number().nullable(),
  architecture: z.object({
    input_modalities: z.array(z.string()),
    output_modalities: z.array(z.string()),
  }),
  pricing: z.object({ prompt: z.string(), completion: z.string() }),
  supported_parameters: z.array(z.string()),
  endpoints: z.array(z.string()),
});
type CatalogModel = z.infer<typeof CatalogModel>;

const ZdrEndpoint = z.object({
  model_id: z.string(),
  safety_retention: z.boolean().nullish(),
});

/** Both lists arrive as `{ data: [...] }`. Rows are checked one by one, so one odd row cannot cost the whole list. */
const RowList = z.object({ data: z.array(z.unknown()) });

/**
 * A free model that can hold a conversation. A zero price alone is not enough
 * (music models are priced per song, not per token), and neither is the
 * ":free" suffix (tools-only models never write text; they are the ones that
 * do not accept max_tokens).
 */
function isFreeChat(model: CatalogModel): boolean {
  return (
    model.id.endsWith(":free") &&
    Number(model.pricing.prompt) === 0 &&
    Number(model.pricing.completion) === 0 &&
    model.architecture.output_modalities.join() === "text" &&
    model.endpoints.includes(CHAT_ENDPOINT) &&
    model.supported_parameters.includes("max_tokens")
  );
}

async function loadRows(path: string, auth: "key" | "none"): Promise<unknown[] | null> {
  const list = RowList.safeParse(await getJson(path, auth));
  return list.success ? list.data.data : null;
}

/** Free chat models in catalog order (most used this week first), or null if the catalog cannot be read. */
async function loadFreeChatModels(): Promise<CatalogModel[] | null> {
  const rows =
    // The account's own list leaves out models that its privacy settings would refuse.
    (await loadRows("/models/user?sort=top-weekly", "key")) ??
    (await loadRows("/models?max_price=0&sort=top-weekly", "none"));
  if (!rows) return null;

  return rows.flatMap((row) => {
    const model = CatalogModel.safeParse(row);
    return model.success && isFreeChat(model.data) ? [model.data] : [];
  });
}

/** Ids of models with a zero-data-retention endpoint, or null if the list cannot be read. */
async function loadZdrIds(): Promise<Set<string> | null> {
  const rows = await loadRows("/endpoints/zdr", "none");
  if (!rows) return null;

  const ids = new Set<string>();
  for (const row of rows) {
    const endpoint = ZdrEndpoint.safeParse(row);
    // The list also holds "safety retention" endpoints, which may keep
    // messages to prevent abuse. Private mode promises that nothing is kept.
    if (endpoint.success && !endpoint.data.safety_retention) ids.add(endpoint.data.model_id);
  }
  return ids;
}

function toFreeModel(model: CatalogModel, zdrIds: Set<string>): FreeModel {
  return {
    id: model.id,
    name: model.name.replace(/\s*\(free\)\s*$/i, ""),
    author: model.id.split("/")[0],
    contextLength: model.context_length,
    vision: model.architecture.input_modalities.includes("image"),
    zdr: zdrIds.has(model.id),
  };
}

let cached: { models: FreeModel[]; refreshAt: number } | null = null;
let inFlight: Promise<FreeModel[]> | null = null;

async function refresh(): Promise<FreeModel[]> {
  try {
    const [models, zdrIds] = await Promise.all([loadFreeChatModels(), loadZdrIds()]);
    const now = Date.now();
    if (models === null) {
      cached = { models: cached?.models ?? [], refreshAt: now + RETRY_MS };
    } else {
      cached = {
        // Without the zero-retention list no model may claim to be private.
        models: models.map((model) => toFreeModel(model, zdrIds ?? new Set())),
        refreshAt: now + (zdrIds ? FRESH_MS : RETRY_MS),
      };
    }
    return cached.models;
  } finally {
    inFlight = null;
  }
}

/**
 * The free chat models available right now, best-known first. Cached for 6
 * hours; a failed refresh keeps the previous list. An empty list means the
 * catalog could not be loaded at all.
 */
export async function getFreeModels(): Promise<FreeModel[]> {
  if (cached && Date.now() < cached.refreshAt) return cached.models;
  // Callers that arrive while a load is under way share it.
  inFlight ??= refresh();
  return inFlight;
}

/** For tests: forget the cached catalog. */
export function resetCatalogCache(): void {
  cached = null;
  inFlight = null;
}
