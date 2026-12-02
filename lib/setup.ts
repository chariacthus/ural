import "server-only";
import { eq } from "drizzle-orm";
import { canonicalKey } from "@/lib/auth/keys";
import { MIN_OWNER_KEY_LENGTH } from "@/lib/auth/owner";
import { getDb } from "@/lib/db";
import { people } from "@/lib/db/schema";
import { MIN_PEPPER_LENGTH, peekSetting } from "@/lib/env";

/*
 * The first-time setup check (GET /api/setup).
 *
 * The entry screen shows no words, so when the site is not set up yet (no
 * database, a missing setting) all the owner sees is a field that shakes.
 * This check says in plain words what is missing.
 *
 * It names settings and says whether they are there. It never shows a value,
 * a length, an address or an error message. And it only answers until the
 * first admin exists: from then on the site is in use, and the check is off.
 */

type Line = { state: "ok" | "MISSING" | "PROBLEM" | "optional"; text: string };

/** How long one reading is reused, so that reloading the page cannot keep the database busy. */
const REUSE_MS = 2_000;

// Once an admin has been seen there is nothing left to check, ever.
let off = false;
let last: { at: number; report: string } | null = null;

/** For tests: forget what earlier calls found. */
export function resetSetupCheck(): void {
  off = false;
  last = null;
}

type Database = "ready" | "in-use" | "not-connected" | "no-tables" | "no-answer";

async function checkDatabase(): Promise<Database> {
  if (!peekSetting("DATABASE_URL")) return "not-connected";
  try {
    const [admin] = await getDb()
      .select({ id: people.id })
      .from(people)
      .where(eq(people.isAdmin, true))
      .limit(1);
    return admin ? "in-use" : "ready";
  } catch (error) {
    // Postgres says 42P01 when a table does not exist. The driver's error
    // may be wrapped, so its cause is looked at too.
    const codes = [error, (error as { cause?: unknown } | null)?.cause].map(
      (problem) => (problem as { code?: unknown } | null)?.code,
    );
    return codes.includes("42P01") ? "no-tables" : "no-answer";
  }
}

function databaseLine(database: Database): Line {
  switch (database) {
    case "not-connected":
      return {
        state: "MISSING",
        text: "database: none is connected. In Vercel, open Storage, add Neon (region Frankfurt, fra1) and connect it to this project.",
      };
    case "no-tables":
      return {
        state: "PROBLEM",
        text: "database: connected, but its tables have not been made yet. Redeploy the project in Vercel: the build makes them.",
      };
    case "no-answer":
      return {
        state: "PROBLEM",
        text: "database: one is connected in Vercel, but it does not answer. Check it under Storage in Vercel.",
      };
    default:
      return { state: "ok", text: "database: connected, and its tables are there." };
  }
}

function settingLines(): Line[] {
  const pepper = peekSetting("SESSION_PEPPER");
  const ownerKey = peekSetting("OWNER_KEY");
  return [
    !pepper
      ? {
          state: "MISSING",
          text: `SESSION_PEPPER: not set. Use ${MIN_PEPPER_LENGTH} or more random letters and digits, and never change it afterwards.`,
        }
      : pepper.length < MIN_PEPPER_LENGTH
        ? { state: "PROBLEM", text: `SESSION_PEPPER: too short. It needs ${MIN_PEPPER_LENGTH} or more characters.` }
        : { state: "ok", text: "SESSION_PEPPER: set." },
    !ownerKey
      ? {
          state: "MISSING",
          text: `OWNER_KEY: not set. This is the key you will type to get in: ${MIN_OWNER_KEY_LENGTH} or more characters.`,
        }
      : canonicalKey(ownerKey).length < MIN_OWNER_KEY_LENGTH
        ? { state: "PROBLEM", text: `OWNER_KEY: too short. It needs ${MIN_OWNER_KEY_LENGTH} or more letters and digits.` }
        : { state: "ok", text: "OWNER_KEY: set." },
    peekSetting("OPENROUTER_API_KEY")
      ? { state: "ok", text: "OPENROUTER_API_KEY: set (whether OpenRouter accepts it shows in the first chat)." }
      : { state: "MISSING", text: "OPENROUTER_API_KEY: not set. Without it ural cannot answer." },
    peekSetting("TAVILY_API_KEY")
      ? { state: "ok", text: "TAVILY_API_KEY: set." }
      : { state: "optional", text: "TAVILY_API_KEY: not set. Everything works without it, except searching the web." },
  ];
}

/**
 * What is and is not set up, as plain text. Null once an admin exists: the
 * check has done its job and no longer answers.
 */
export async function setupReport(): Promise<string | null> {
  if (off) return null;
  if (last && Date.now() - last.at < REUSE_MS) return last.report;

  const database = await checkDatabase();
  if (database === "in-use") {
    off = true;
    last = null;
    return null;
  }

  const lines = [databaseLine(database), ...settingLines()];
  const ready = lines.every((line) => line.state === "ok" || line.state === "optional");
  const report = [
    "ural setup check",
    "",
    ...lines.map((line) => `${line.state.padEnd(8)} ${line.text}`),
    "",
    ready
      ? "Everything needed is in place. Go to the start page and enter with your OWNER_KEY. After that first entry this check switches itself off."
      : "Settings are added in Vercel under Settings > Environment Variables. A change only counts after a redeploy: Deployments > the latest one > Redeploy. Then load this page again.",
    "",
  ].join("\n");

  last = { at: Date.now(), report };
  return report;
}
