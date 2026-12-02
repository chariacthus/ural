import { db } from "./support/db";
import { expect, test } from "./support/fixtures";

/*
 * PLAN.md section 5: the data model, as the migrations in ./drizzle create it
 * in an empty database (global-setup.ts starts from nothing on every run).
 */

const PLANNED: Record<string, string[]> = {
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
  messages: [
    "id",
    "chat_id",
    "role",
    "content",
    "model",
    "attachments",
    "sources",
    "created_at",
  ],
  memories: ["id", "person_id", "text", "created_at"],
  entry_attempts: ["ip_hash", "failures", "window_started_at", "locked_until"],
  usage: ["day", "tavily_searches"],
};

type Column = { table_name: string; column_name: string; data_type: string };

async function columns(): Promise<Column[]> {
  const { rows } = await db().query<Column>(
    `select table_name, column_name, data_type
     from information_schema.columns where table_schema = 'public'`,
  );
  return rows;
}

test.describe("the schema the migrations create (PLAN.md section 5)", () => {
  for (const [table, planned] of Object.entries(PLANNED)) {
    test(`${table} has the planned columns`, async () => {
      const actual = (await columns())
        .filter((column) => column.table_name === table)
        .map((column) => column.column_name);

      expect(actual).toEqual(expect.arrayContaining(planned));
    });
  }

  test("all ids are UUIDs and all timestamps carry their time zone (UTC)", async () => {
    const all = await columns();

    const ids = all.filter((column) => /^(id|.+_id)$/.test(column.column_name));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((column) => column.data_type !== "uuid")).toEqual([]);

    const times = all.filter((column) => /_(at|until)$/.test(column.column_name));
    expect(times.length).toBeGreaterThan(0);
    expect(times.filter((column) => column.data_type !== "timestamp with time zone")).toEqual([]);
  });

  test("there is no column for an address, a place, a file or a recording (hard rule 6)", async () => {
    const names = (await columns())
      .map((column) => column.column_name)
      // The entry rate limit keeps an HMAC of the address, which is the point.
      .filter((name) => name !== "ip_hash");

    expect(
      names.filter((name) => /(^|_)(ip|address|country|location|city|lat|lon|file|audio|data)(_|$)/.test(name)),
    ).toEqual([]);
  });

  test("two people cannot have the same key", async () => {
    const insert = "insert into people (name, key_hash) values ($1, 'same-hash')";
    await db().query(insert, ["one"]);

    await expect(db().query(insert, ["two"])).rejects.toMatchObject({ code: "23505" });
  });

  test("a new person is on, not an admin, has sound on and has not seen the intro", async () => {
    const { rows } = await db().query(
      `insert into people (name, key_hash) values ('new', 'new-hash')
       returning is_admin, active, sound_on, intro_seen_at`,
    );

    expect(rows[0]).toEqual({
      is_admin: false,
      active: true,
      sound_on: false,
      intro_seen_at: null,
    });
  });

});
