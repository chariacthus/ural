import { beforeEach, describe, expect, test, vi } from "vitest";
import { resetSetupCheck, setupReport } from "@/lib/setup";

/*
 * The setup check when the database is there but not usable. The database
 * itself is replaced here, so that it can fail in the ways a real one does.
 */

const database = vi.hoisted(() => ({ failure: null as unknown }));
vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => {
      throw database.failure;
    },
  }),
}));

const line = (text: string) => text.split("\n").find((row) => row.includes("database:")) ?? "";

beforeEach(() => {
  resetSetupCheck();
});

describe("the database line of the setup check", () => {
  test("a database without tables: redeploy, the build makes them", async () => {
    database.failure = Object.assign(new Error('relation "people" does not exist'), { code: "42P01" });

    const text = (await setupReport())!;

    expect(line(text)).toMatch(/^PROBLEM .*tables have not been made yet.*Redeploy/);
  });

  test("the same when the driver wraps the error in another one", async () => {
    const cause = Object.assign(new Error('relation "people" does not exist'), { code: "42P01" });
    database.failure = new Error("Failed query", { cause });

    expect(line((await setupReport())!)).toMatch(/^PROBLEM .*tables have not been made yet/);
  });

  test("a database that does not answer is said to be connected but silent", async () => {
    database.failure = Object.assign(new Error("connect ECONNREFUSED 10.1.2.3:5432"), { code: "ECONNREFUSED" });

    const text = (await setupReport())!;

    expect(line(text)).toMatch(/^PROBLEM .*does not answer/);
    // Nothing of the error itself is passed on: no message, no address.
    expect(text).not.toMatch(/ECONNREFUSED|10\.1\.2\.3|5432/);
  });
});
