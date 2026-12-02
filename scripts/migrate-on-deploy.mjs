// Runs before `next build` on Vercel (see vercel.json): applies any database
// migrations that have not been applied yet. Safe to run repeatedly.
//
// If the database is not connected yet, the build still succeeds, so the very
// first deploy works before Neon is added.
import { spawnSync } from "node:child_process";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!url) {
  console.log("[ural] No DATABASE_URL at build time: skipping database migrations.");
  process.exit(0);
}

console.log("[ural] Applying database migrations.");
const result = spawnSync("npx", ["drizzle-kit", "migrate"], { stdio: "inherit" });
process.exit(result.status ?? 1);
