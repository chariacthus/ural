/*
 * The hard rule (PLAN.md section 2): only free models are ever requested.
 *
 * This file has no server code in it, so lib/models.ts can use it as well.
 */

/** The free router: OpenRouter picks any free model. The last resort. */
export const FREE_ROUTER = "openrouter/free";

/** A request names a primary model and at most two backups. */
export const MAX_MODELS = 3;

export function isFreeModelId(id: string): boolean {
  return id === FREE_ROUTER || id.endsWith(":free");
}

/**
 * Throws unless `models` is one to three free model ids.
 *
 * OpenRouter bills a request as the model that answered, so a single paid id
 * among the backups would cost money the moment the free ones before it were
 * busy. This check runs before every request and is the last line of defence.
 */
export function assertFreeModels(models: readonly string[]): void {
  if (models.length < 1 || models.length > MAX_MODELS) {
    throw new Error(`Expected 1 to ${MAX_MODELS} model ids, got ${models.length}`);
  }
  const paid = models.find((id) => !isFreeModelId(id));
  if (paid !== undefined) {
    throw new Error(`Refusing to request a model that is not free: ${paid}`);
  }
}
