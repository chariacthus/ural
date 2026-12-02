import path from "node:path";
import type { FullConfig } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db, everythingStored, keyHash, people } from "./support/db";
import { BASE_URL, FIRST_BOOT_ENV, SITE_KEY } from "./support/env";

/*
 * Runs once, after the server under test is up and before any test.
 *
 * 1. Creates the schema by applying the migrations in ./drizzle to a database
 *    with nothing in it. Whatever an earlier run left is dropped first, so
 *    every run proves that the migrations work from scratch.
 * 2. Watches the server's first boot. "If no admin exists, create one from
 *    OWNER_KEY" (PLAN.md section 8.9) happens once per server process, so it
 *    can only be observed here. What was seen is handed to
 *    first-boot.api.e2e.ts, which does the judging.
 */

export type FirstBoot = {
  /** GET /api/setup before anyone has entered: the first-time setup check. */
  setupBefore: { status: number; contentType: string | null; text: string };
  /** Its status once the owner has entered. */
  setupAfter: number;
  /** Status of the very first POST /api/enter, made with the site's key. */
  status: number;
  people: { name: string; admin: boolean; active: boolean; keyIsHashed: boolean }[];
  ownerKeyReadable: boolean;
};

/** Back to a database with nothing in it: no tables, no migration journal. */
async function startFromNothing(): Promise<void> {
  await db().query(
    "drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade",
  );
}

async function watchFirstBoot(): Promise<FirstBoot> {
  const before = await fetch(`${BASE_URL}/api/setup`);
  const setupBefore = {
    status: before.status,
    contentType: before.headers.get("content-type"),
    text: await before.text(),
  };

  const response = await fetch(`${BASE_URL}/api/enter`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE_URL,
      "x-real-ip": "10.255.255.1",
      "x-forwarded-for": "10.255.255.1",
    },
    body: JSON.stringify({ key: SITE_KEY }),
  });

  // The setup check reuses a reading for two seconds.
  await new Promise((later) => setTimeout(later, 2_300));
  const setupAfter = (await fetch(`${BASE_URL}/api/setup`)).status;

  return {
    setupBefore,
    setupAfter,
    status: response.status,
    people: (await people()).map((person) => ({
      name: person.name,
      admin: person.is_admin,
      active: person.active,
      keyIsHashed: person.key_hash === keyHash(SITE_KEY),
    })),
    ownerKeyReadable: (await everythingStored()).includes(SITE_KEY),
  };
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  // The migrations live next to playwright.config.ts, wherever the run started.
  const root = config.configFile ? path.dirname(config.configFile) : process.cwd();

  try {
    await startFromNothing();
    await migrate(drizzle({ client: db() }), { migrationsFolder: path.join(root, "drizzle") });
    process.env[FIRST_BOOT_ENV] = JSON.stringify(await watchFirstBoot());
  } finally {
    await closeDb();
  }
}
