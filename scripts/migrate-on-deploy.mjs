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

const ownerKey = process.env.OWNER_KEY ?? "";
if (ownerKey && ownerKey.trim().length < 12) {
  console.warn("[ural] OWNER_KEY is shorter than 12 characters. The site will refuse to create the admin from it.");
}

console.log("[ural] Applying database migrations.");
const result = spawnSync("npx", ["drizzle-kit", "migrate"], { stdio: "inherit" });

if (result.status !== 0) {
  console.error(
    [
      "[ural] The database migrations failed, so the build was stopped.",
      "[ural] Usual causes: the Neon database is not connected to this Vercel project for this",
      "[ural] environment (Production or Preview), or its connection string is wrong.",
    ].join("\n"),
  );
}
process.exit(result.status ?? 1);
