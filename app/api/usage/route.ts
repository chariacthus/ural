import { json, route } from "@/lib/api/route";
import { getDailyUsage } from "@/lib/openrouter";

/**
 * GET /api/usage: today's free-model requests (PLAN.md section 8.7).
 * `usage` is null when OpenRouter cannot say; that is not an error.
 */
export const GET = route({ access: "person" }, async () => {
  return json({ usage: await getDailyUsage() });
});
