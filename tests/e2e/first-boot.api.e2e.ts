import type { FirstBoot } from "./global-setup";
import { FIRST_BOOT_ENV } from "./support/env";
import { expect, test } from "./support/fixtures";

/*
 * PLAN.md 8.9: "On first boot, if no admin exists, create one from OWNER_KEY."
 *
 * The server does this once per process, so it cannot be repeated per test.
 * global-setup.ts makes the very first request to a fresh server with an
 * empty database and notes what happened; these tests judge the notes.
 */

function firstBoot(): FirstBoot {
  const noted = process.env[FIRST_BOOT_ENV];
  if (!noted) throw new Error("global-setup.ts did not note the first boot");
  return JSON.parse(noted);
}

test.describe("first boot with an empty database (PLAN.md 8.9)", () => {
  test("OWNER_KEY is accepted as a key", () => {
    expect(firstBoot().status).toBe(200);
  });

  test("it created exactly one person: an admin who is on", () => {
    expect(firstBoot().people).toHaveLength(1);
    expect(firstBoot().people[0]).toMatchObject({ admin: true, active: true });
  });

  test("the owner's key is stored as its HMAC only", () => {
    expect(firstBoot().people[0].keyIsHashed).toBe(true);
    expect(firstBoot().ownerKeyReadable).toBe(false);
  });
});
