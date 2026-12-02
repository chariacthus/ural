import { describe, expect, it } from "vitest";
import { canonicalKey, generateKey, hashKey } from "@/lib/auth/keys";

describe("keys (PLAN.md section 8.9)", () => {
  it("generates 7 groups of 4 lowercase base32 characters", () => {
    expect(generateKey()).toMatch(/^(?:[a-z2-7]{4}-){6}[a-z2-7]{4}$/);
  });

  it("hashes equivalent spellings of a generated key to the same value", () => {
    const key = generateKey();
    const typed = ` ${key.replaceAll("-", "").toUpperCase()} `;
    expect(canonicalKey(typed)).toBe(key);
    expect(hashKey(typed)).toBe(hashKey(key));
  });
});
