import { describe, expect, test, vi } from "vitest";
import { getDb, isNeonUrl } from "@/lib/db";

/*
 * lib/db/index.ts: production talks to Neon over HTTP, everything else
 * (local development, these tests) uses an ordinary Postgres connection.
 */

describe("isNeonUrl: which driver a database URL gets", () => {
  // The setup forces the Postgres driver; these tests are about the URL alone.
  const byUrlAlone = () => vi.stubEnv("DATABASE_DRIVER", undefined);

  test("a Neon host uses Neon's HTTP driver", () => {
    byUrlAlone();

    expect(isNeonUrl("postgres://user@ep-test-123456.eu-central-1.aws.neon.tech/neondb")).toBe(true);
    expect(isNeonUrl("postgresql://user@ep-test-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require")).toBe(true);
  });

  test("any other host uses the ordinary Postgres driver", () => {
    byUrlAlone();

    expect(isNeonUrl("postgres://postgres@127.0.0.1:54330/ural_test")).toBe(false);
    expect(isNeonUrl("postgres://postgres@localhost/ural_dev")).toBe(false);
    expect(isNeonUrl("postgres://user@db.example.com/neon.tech")).toBe(false);
    expect(isNeonUrl("postgres://user@not-neon.tech/db")).toBe(false);
  });

  test("something that is not a URL does not crash the check", () => {
    byUrlAlone();

    expect(isNeonUrl("")).toBe(false);
    expect(isNeonUrl("not a url")).toBe(false);
  });

  test("DATABASE_DRIVER overrides the guess in both directions", () => {
    vi.stubEnv("DATABASE_DRIVER", "pg");
    expect(isNeonUrl("postgres://user@ep-test-123456.eu-central-1.aws.neon.tech/neondb")).toBe(false);

    vi.stubEnv("DATABASE_DRIVER", "neon");
    expect(isNeonUrl("postgres://postgres@127.0.0.1:54330/ural_test")).toBe(true);
  });
});

describe("getDb", () => {
  test("gives the same connection every time: one pool per server process", () => {
    expect(getDb()).toBe(getDb());
  });

  test("survives a module reload, as happens on every edit in development", async () => {
    const before = getDb();
    vi.resetModules();
    const reloaded = await import("@/lib/db");

    expect(reloaded.getDb()).toBe(before);
  });
});
