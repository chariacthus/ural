import { defineConfig } from "drizzle-kit";

// drizzle-kit does not read Next.js env files by itself.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // The file is optional.
  }
}

// Migrations need a direct connection; Neon's integration provides one as
// DATABASE_URL_UNPOOLED next to the pooled DATABASE_URL.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "";

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
});
