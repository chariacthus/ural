import { json, route } from "@/lib/api/route";
import { peekSetting } from "@/lib/env";
import { getDailyUsage } from "@/lib/openrouter";

/**
 * GET /api/usage: today's free-model requests (PLAN.md section 8.7).
 * `usage` is null when OpenRouter cannot say; that is not an error.
 * `web` says whether web search is set up at all, so the browser does not
 * offer a search that cannot happen.
 */
export const GET = route({ access: "person" }, async () => {
  return json({ usage: await getDailyUsage(), web: Boolean(peekSetting("TAVILY_API_KEY")) });
});
