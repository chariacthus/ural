import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";

/*
 * The database connection.
 *
 * In production the database is Neon and we talk to it with Neon's serverless
 * driver over HTTP: every query is one stateless request, which suits Vercel
 * functions. Any other Postgres URL (local development and tests) uses a
 * normal connection pool.
 *
 * The HTTP driver has no interactive transactions, so every operation in this
 * codebase is written as a single SQL statement, with the query builder
 * (`select`, `insert`, `update`, `delete`), which behaves the same on both
 * drivers. The members that differ are removed from the type below, so using
 * one of them is a compile error rather than a surprise in production.
 */
export type Db = Omit<NeonHttpDatabase, "transaction" | "batch" | "$withAuth" | "execute">;

export function isNeonUrl(url: string): boolean {
  const forced = process.env.DATABASE_DRIVER;
  if (forced === "neon") return true;
  if (forced === "pg") return false;
  try {
    const host = new URL(url).hostname;
    return host.endsWith(".neon.tech") || host.endsWith(".neon.build");
  } catch {
    return false;
  }
}

function connect(): Db {
  const url = env.DATABASE_URL;
  if (isNeonUrl(url)) return drizzleNeon({ client: neon(url) });
  return drizzlePg({ client: new Pool({ connectionString: url, max: 5 }) }) as unknown as Db;
}

// One connection per server process, also across hot reloads in development.
const globalForDb = globalThis as unknown as { __uralDb?: Db };

export function getDb(): Db {
  return (globalForDb.__uralDb ??= connect());
}
