import { eq, is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, test } from "vitest";
import * as schema from "@/lib/db/schema";
import { emptyDatabase, testDb } from "./helpers/db";

/*
 * PLAN.md 5, the data model, checked in the database that the migrations in
 * ./drizzle produce (the test run applies them, see setup/global-setup.ts).
 */

/** PLAN.md section 5, table by table. */
const PLAN_TABLES: Record<string, string[]> = {
  people: [
    "id",
    "name",
    "key_hash",
    "is_admin",
    "active",
    "intro_seen_at",
    "sound_on",
    "created_at",
    "last_seen_at",
  ],
  sessions: ["id", "person_id", "token_hash", "created_at", "last_seen_at", "revoked_at"],
  chats: ["id", "person_id", "title", "private_mode", "created_at", "updated_at", "deleted_at"],
  messages: ["id", "chat_id", "role", "content", "model", "attachments", "sources", "created_at"],
  memories: ["id", "person_id", "text", "created_at"],
  entry_attempts: ["ip_hash", "failures", "window_started_at", "locked_until"],
  usage: ["day", "tavily_searches"],
};

type Column = {
  table: string;
  name: string;
  type: string;
  nullable: boolean;
  fallback: string | null;
};

/** Every column of every table the migrations created. */
async function migratedColumns(): Promise<Column[]> {
  const result = await testDb().execute<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>(sql`
    select table_name, column_name, data_type, is_nullable, column_default
    from information_schema.columns
    where table_schema = 'public'
    order by table_name, ordinal_position
  `);
  return result.rows.map((row) => ({
    table: row.table_name,
    name: row.column_name,
    type: row.data_type,
    nullable: row.is_nullable === "YES",
    fallback: row.column_default,
  }));
}

/** The tables lib/db/schema.ts describes. */
const tables = Object.values<unknown>(schema).filter((value): value is PgTable =>
  is(value, PgTable),
);

beforeEach(emptyDatabase);

describe("the migrated database has the tables and columns of PLAN.md section 5", () => {
  test("exactly the seven tables", async () => {
    const found = new Set((await migratedColumns()).map((column) => column.table));

    expect([...found].sort()).toEqual(Object.keys(PLAN_TABLES).sort());
  });

  test.each(Object.entries(PLAN_TABLES))("%s has exactly its columns", async (table, columns) => {
    const found = (await migratedColumns())
      .filter((column) => column.table === table)
      .map((column) => column.name);

    expect(found.sort()).toEqual([...columns].sort());
  });

  test("all ids are UUIDs, made by the database", async () => {
    const ids = (await migratedColumns()).filter((column) => /(^|_)id$/.test(column.name));

    expect(ids.length).toBeGreaterThan(0);
    for (const column of ids) expect(column).toMatchObject({ type: "uuid", nullable: false });
    for (const column of ids.filter((id) => id.name === "id")) {
      expect(column.fallback).toBe("gen_random_uuid()");
    }
  });

  test("all times are stored with their time zone, so they are unambiguous UTC instants", async () => {
    const times = (await migratedColumns()).filter((column) => column.name.endsWith("_at"));

    expect(times.length).toBeGreaterThan(0);
    for (const column of times) expect(column.type).toBe("timestamp with time zone");
    expect((await migratedColumns()).map((column) => column.type)).not.toContain(
      "timestamp without time zone",
    );
  });

  test("the defaults: sound off (no longer used), private mode off, a new person is on and not an admin", async () => {
    const fallback = async (table: string, name: string) =>
      (await migratedColumns()).find((column) => column.table === table && column.name === name)
        ?.fallback;

    expect(await fallback("people", "sound_on")).toBe("false");
    expect(await fallback("people", "active")).toBe("true");
    expect(await fallback("people", "is_admin")).toBe("false");
    expect(await fallback("chats", "private_mode")).toBe("false");
  });
});

describe("the migrations in ./drizzle match lib/db/schema.ts", () => {
  test("schema.ts describes the same tables", () => {
    const described = tables.map((table) => getTableConfig(table).name).sort();

    expect(described).toEqual(Object.keys(PLAN_TABLES).sort());
  });

  test("every column has the same name, type and nullability in both", async () => {
    // If this fails, the schema changed without `npm run db:generate`.
    const described = tables.flatMap((table) => {
      const config = getTableConfig(table);
      return config.columns.map((column) => ({
        table: config.name,
        name: column.name,
        type: column.getSQLType(),
        nullable: !column.notNull,
      }));
    });
    const migrated = (await migratedColumns()).map(({ table, name, type, nullable }) => ({
      table,
      name,
      type,
      nullable,
    }));
    const byName = (a: { table: string; name: string }, b: { table: string; name: string }) =>
      `${a.table}.${a.name}`.localeCompare(`${b.table}.${b.name}`);

    expect(described.sort(byName)).toEqual(migrated.sort(byName));
  });
});

describe("what the database itself guarantees", () => {
  const { people, sessions, chats, messages, memories } = schema;

  async function insertPerson(keyHash: string): Promise<string> {
    const [row] = await testDb().insert(people).values({ name: "someone", keyHash }).returning();
    return row.id;
  }

  test("two people cannot have the same key hash", async () => {
    await insertPerson("the same hash");

    await expect(insertPerson("the same hash")).rejects.toThrow();
  });

  test("two sessions cannot have the same token hash", async () => {
    const personId = await insertPerson("a hash");
    await testDb().insert(sessions).values({ personId, tokenHash: "the same hash" });

    await expect(
      testDb().insert(sessions).values({ personId, tokenHash: "the same hash" }),
    ).rejects.toThrow();
  });

  test("a session cannot belong to nobody", async () => {
    await expect(
      testDb()
        .insert(sessions)
        .values({ personId: "00000000-0000-4000-8000-000000000000", tokenHash: "a hash" }),
    ).rejects.toThrow();
  });

  test("there is one rate-limit record per address hash", async () => {
    await testDb().insert(schema.entryAttempts).values({ ipHash: "the same hash" });

    await expect(
      testDb().insert(schema.entryAttempts).values({ ipHash: "the same hash" }),
    ).rejects.toThrow();
  });

  test("deleting a person deletes their sessions, chats, messages and memories", async () => {
    const personId = await insertPerson("a hash");
    const otherId = await insertPerson("another hash");
    await testDb().insert(sessions).values([
      { personId, tokenHash: "token 1" },
      { personId: otherId, tokenHash: "token 2" },
    ]);
    const [chat] = await testDb().insert(chats).values({ personId, title: "a chat" }).returning();
    await testDb().insert(messages).values({ chatId: chat.id, role: "user", content: "hello" });
    await testDb().insert(memories).values({ personId, text: "likes tea" });

    await testDb().delete(people).where(eq(people.id, personId));

    expect(await testDb().select().from(sessions)).toMatchObject([{ personId: otherId }]);
    expect(await testDb().select().from(chats)).toEqual([]);
    expect(await testDb().select().from(messages)).toEqual([]);
    expect(await testDb().select().from(memories)).toEqual([]);
  });
});
