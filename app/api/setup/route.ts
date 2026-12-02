import { empty, route } from "@/lib/api/route";
import { setupReport } from "@/lib/setup";

/**
 * GET /api/setup: the first-time setup check, as plain text. It names what
 * is missing and never shows a value. Once someone has entered it answers 404.
 */
export const GET = route({ access: "public" }, async () => {
  const report = await setupReport();
  if (report === null) return empty(404);
  return new Response(report, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
});
