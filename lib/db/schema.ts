import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * The whole data model (PLAN.md section 5). All ids are UUIDs and all
 * timestamps are stored in UTC (timestamptz).
 *
 * What is deliberately absent: uploaded files, voice audio, IP addresses and
 * location are never stored.
 */

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const people = pgTable("people", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** HMAC-SHA256 of the person's key with SESSION_PEPPER, hex. */
  keyHash: text("key_hash").notNull().unique(),
  isAdmin: boolean("is_admin").notNull().default(false),
  active: boolean("active").notNull().default(true),
  introSeenAt: timestamp("intro_seen_at", { withTimezone: true }),
  // No longer used: the intro has no sound (the owner's choice, 2 December 2026).
  // The column stays so that no migration has to delete anything.
  soundOn: boolean("sound_on").notNull().default(false),
  createdAt: createdAt(),
  /** Null until the person has entered for the first time. */
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** SHA-256 of the cookie token, hex. The token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("sessions_person_idx").on(t.personId)],
);

export const chats = pgTable(
  "chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    privateMode: boolean("private_mode").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("chats_person_updated_idx").on(t.personId, t.updatedAt)],
);

/** Names and types only. File data is never stored. */
export type StoredAttachment = { name: string; type: string };

/** A web result that was given to the model for an answer. */
export type StoredSource = { title: string; url: string };

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    content: text("content").notNull(),
    /** The model that answered (assistant messages only). */
    model: text("model"),
    attachments: jsonb("attachments").$type<StoredAttachment[]>(),
    sources: jsonb("sources").$type<StoredSource[]>(),
    createdAt: createdAt(),
  },
  (t) => [index("messages_chat_created_idx").on(t.chatId, t.createdAt)],
);

export const memories = pgTable(
  "memories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("memories_person_idx").on(t.personId, t.createdAt)],
);

/** Entry rate limit, keyed by an HMAC of the IP address (never the address). */
export const entryAttempts = pgTable("entry_attempts", {
  ipHash: text("ip_hash").primaryKey(),
  failures: integer("failures").notNull().default(0),
  windowStartedAt: timestamp("window_started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

/** One row per UTC day, for the monthly Tavily count shown to the admin. */
export const usage = pgTable("usage", {
  day: date("day").primaryKey(),
  tavilySearches: integer("tavily_searches").notNull().default(0),
});

export type Person = typeof people.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Chat = typeof chats.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Memory = typeof memories.$inferSelect;
