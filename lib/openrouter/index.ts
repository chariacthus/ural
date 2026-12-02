import "server-only";

/*
 * Everything ural asks of OpenRouter goes through this module. Nothing else
 * in the codebase talks to OpenRouter or reads OPENROUTER_API_KEY.
 *
 * Hard rule (PLAN.md section 2): only free models are ever requested. Every
 * model id sent must end in ":free" or be the free router "openrouter/free";
 * anything else is a programming error and must throw before a request is
 * made.
 *
 * The base URL comes from OPENROUTER_BASE_URL (default
 * https://openrouter.ai/api/v1) so tests can point it at a local stand-in:
 * tests/mocks/openrouter-server.mjs.
 *
 * Where things are:
 *   completion.ts  streamCompletion: the request, the silent fallback
 *   sse.ts         reading the streamed answer
 *   errors.ts      which failure means which error code
 *   catalog.ts     getFreeModels: the cached list of free chat models
 *   usage.ts       getDailyUsage: today's request counter
 *   free.ts        the free router's id and the free-models-only check
 *   http.ts        base URL, key and JSON lookups
 *   types.ts       the types exported below
 */

export { FREE_ROUTER } from "./free";
export type {
  CompletionEvent,
  CompletionInput,
  ContentPart,
  FreeModel,
  ModelMessage,
} from "./types";
export { streamCompletion } from "./completion";
export { getFreeModels } from "./catalog";
export { getDailyUsage, knownDailyUsage } from "./usage";
