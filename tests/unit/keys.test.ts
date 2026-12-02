import { createHash, createHmac } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import {
  canonicalKey,
  generateKey,
  hashIp,
  hashKey,
  hashToken,
  newSessionToken,
  safeEqualHex,
} from "@/lib/auth/keys";
import { TEST_PEPPER } from "./setup/test-env";

const GENERATED_SHAPE = /^[a-z2-7]{4}(-[a-z2-7]{4}){6}$/;
const HEX_DIGEST = /^[0-9a-f]{64}$/;

/** A key of the generated shape, written out so the spellings below are readable. */
const KEY = "abcd-efgh-ijkl-mnop-qrst-uvwx-yz23";
const OTHER_PEPPER = "another-pepper-not-a-secret-0123456789ab";

describe("generateKey (PLAN.md 8.9: a random key in lowercase base32)", () => {
  test("is 7 groups of 4 lowercase base32 characters, joined by dashes", () => {
    for (let i = 0; i < 200; i++) expect(generateKey()).toMatch(GENERATED_SHAPE);
  });

  test("holds at least the 128 random bits the plan asks for", () => {
    const characters = generateKey().replace(/-/g, "").length;
    expect(characters * 5).toBeGreaterThanOrEqual(128);
  });

  test("never repeats across many keys", () => {
    const keys = Array.from({ length: 5000 }, generateKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("uses the whole base32 alphabet and nothing outside it", () => {
    const seen = new Set(Array.from({ length: 2000 }, generateKey).join("").replace(/-/g, ""));
    expect([...seen].sort().join("")).toBe("234567abcdefghijklmnopqrstuvwxyz");
  });

  test("is already in canonical form", () => {
    const key = generateKey();
    expect(canonicalKey(key)).toBe(key);
  });
});

describe("canonicalKey: the spelling of a key that gets hashed", () => {
  test("a generated key may be typed in capitals", () => {
    expect(canonicalKey(KEY.toUpperCase())).toBe(KEY);
    expect(canonicalKey("Abcd-EFGH-ijkl-MnOp-qrst-uvwx-yz23")).toBe(KEY);
  });

  test("a generated key may be typed without the dashes", () => {
    expect(canonicalKey(KEY.replace(/-/g, ""))).toBe(KEY);
  });

  test("a generated key may be typed with spaces instead of dashes", () => {
    expect(canonicalKey(KEY.replace(/-/g, " "))).toBe(KEY);
    expect(canonicalKey("abcd efgh-ijkl  mnop\tqrst-uvwx yz23")).toBe(KEY);
  });

  test("whitespace around a key is ignored", () => {
    expect(canonicalKey(`  ${KEY}\n`)).toBe(KEY);
    expect(canonicalKey("\t my own key \r\n")).toBe("my own key");
  });

  test("Unicode look-alikes are normalised (NFKC)", () => {
    // Full-width letters, as some phone keyboards produce them.
    const fullWidth = KEY.replace(/[a-z2-7]/g, (c) => String.fromCodePoint(c.codePointAt(0)! + 0xfee0));
    expect(fullWidth).not.toBe(KEY);
    expect(canonicalKey(fullWidth)).toBe(KEY);

    // "é" typed as one code point or as "e" plus a combining accent.
    expect(canonicalKey("café key")).toBe(canonicalKey("café key"));

    // A no-break space counts as a space.
    expect(canonicalKey(KEY.replace(/-/g, " "))).toBe(KEY);
  });

  describe("a key that is not of the generated shape must match exactly", () => {
    test.each([
      ["letter case is kept", "Owner-Key"],
      ["dashes are kept", "my-own-key"],
      ["inner spaces are kept", "my own  key"],
      ["27 base32 characters", "ABCDEFGHIJKLMNOPQRSTUVWXYZ2"],
      ["29 base32 characters", "ABCDEFGHIJKLMNOPQRSTUVWXYZ234"],
      ["28 characters, one of them outside base32 (1)", "ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ21"],
      ["28 characters, one of them outside base32 (_)", "ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ2_"],
    ])("%s", (_why, key) => {
      expect(canonicalKey(key)).toBe(key);
    });
  });
});

describe("hashKey (PLAN.md 5: HMAC-SHA256 of the key with SESSION_PEPPER)", () => {
  test("is the HMAC-SHA256 of the key, keyed with the pepper, in lowercase hex", () => {
    const expected = createHmac("sha256", TEST_PEPPER).update("my own key").digest("hex");
    expect(hashKey("my own key")).toBe(expected);
    expect(hashKey(KEY)).toBe(createHmac("sha256", TEST_PEPPER).update(KEY).digest("hex"));
    expect(hashKey(KEY)).toMatch(HEX_DIGEST);
  });

  test("is stable: the same key always gives the same hash", () => {
    expect(hashKey(KEY)).toBe(hashKey(KEY));
  });

  test("differs from key to key", () => {
    const hashes = Array.from({ length: 500 }, () => hashKey(generateKey()));
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(hashKey("my own key")).not.toBe(hashKey("my own kez"));
  });

  test("is the same for every accepted spelling of a generated key", () => {
    const hash = hashKey(KEY);
    expect(hashKey(KEY.toUpperCase())).toBe(hash);
    expect(hashKey(KEY.replace(/-/g, ""))).toBe(hash);
    expect(hashKey(KEY.replace(/-/g, " "))).toBe(hash);
    expect(hashKey(`  ${KEY}  `)).toBe(hash);
  });

  test("differs when a key that is not of the generated shape is spelled differently", () => {
    expect(hashKey("Owner-Key")).not.toBe(hashKey("owner-key"));
    expect(hashKey("my-own-key")).not.toBe(hashKey("myownkey"));
  });

  test("depends on the pepper", () => {
    const before = hashKey(KEY);
    vi.stubEnv("SESSION_PEPPER", OTHER_PEPPER);
    expect(hashKey(KEY)).not.toBe(before);
  });

  test("is not a plain SHA-256 of the key", () => {
    expect(hashKey(KEY)).not.toBe(createHash("sha256").update(KEY).digest("hex"));
  });

  test("refuses to work without a pepper of at least 32 characters", () => {
    vi.stubEnv("SESSION_PEPPER", "too-short");
    expect(() => hashKey(KEY)).toThrow();
    vi.stubEnv("SESSION_PEPPER", undefined);
    expect(() => hashKey(KEY)).toThrow();
  });
});

describe("hashIp (PLAN.md 5: entry_attempts holds an HMAC of the IP, not the IP)", () => {
  const IP = "203.0.113.7";

  test("is a stable hex digest that does not contain the address", () => {
    expect(hashIp(IP)).toMatch(HEX_DIGEST);
    expect(hashIp(IP)).toBe(hashIp(IP));
    expect(hashIp(IP)).not.toContain(IP);
  });

  test("differs from address to address", () => {
    expect(hashIp(IP)).not.toBe(hashIp("203.0.113.8"));
    expect(hashIp("2001:db8::1")).not.toBe(hashIp("2001:db8::2"));
  });

  test("is not the key hash of the same string", () => {
    // Otherwise a key equal to someone's address would share a hash with it.
    expect(hashIp(IP)).not.toBe(hashKey(IP));
    expect(hashIp(KEY)).not.toBe(hashKey(KEY));
  });

  test("depends on the pepper, so addresses cannot be guessed from the stored hashes", () => {
    const before = hashIp(IP);
    expect(before).not.toBe(createHash("sha256").update(IP).digest("hex"));
    vi.stubEnv("SESSION_PEPPER", OTHER_PEPPER);
    expect(hashIp(IP)).not.toBe(before);
  });
});

describe("newSessionToken (PLAN.md 7.2: a random 32-byte token)", () => {
  test("is 43 base64url characters, which is 32 bytes", () => {
    for (let i = 0; i < 200; i++) {
      const token = newSessionToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
    }
  });

  test("never repeats across many tokens", () => {
    const tokens = Array.from({ length: 5000 }, newSessionToken);
    expect(new Set(tokens).size).toBe(tokens.length);
  });
});

describe("hashToken (PLAN.md 5: SHA-256 of the cookie token)", () => {
  test("is the SHA-256 of the token in lowercase hex", () => {
    const token = newSessionToken();
    expect(hashToken(token)).toBe(createHash("sha256").update(token).digest("hex"));
    expect(hashToken(token)).toMatch(HEX_DIGEST);
  });

  test("is stable and differs from token to token", () => {
    const [a, b] = [newSessionToken(), newSessionToken()];
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toBe(hashToken(b));
  });

  test("does not depend on the pepper", () => {
    const token = newSessionToken();
    const before = hashToken(token);
    vi.stubEnv("SESSION_PEPPER", OTHER_PEPPER);
    expect(hashToken(token)).toBe(before);
  });
});

describe("safeEqualHex: comparing two hex digests", () => {
  const A = hashToken("a");
  const B = hashToken("b");

  test("equal digests are equal", () => {
    expect(safeEqualHex(A, A)).toBe(true);
    expect(safeEqualHex(A, String(A))).toBe(true);
  });

  test("different digests are not", () => {
    expect(safeEqualHex(A, B)).toBe(false);
    // Differing in the first or only in the last character.
    expect(safeEqualHex(`0${A.slice(1)}`, `1${A.slice(1)}`)).toBe(false);
    expect(safeEqualHex(`${A.slice(0, -1)}0`, `${A.slice(0, -1)}1`)).toBe(false);
  });

  test("digests of different lengths are never equal", () => {
    expect(safeEqualHex(A, A.slice(0, 32))).toBe(false);
    expect(safeEqualHex(A.slice(0, 32), A)).toBe(false);
    expect(safeEqualHex(A, `${A}00`)).toBe(false);
  });

  test("an empty value equals nothing, not even another empty value", () => {
    expect(safeEqualHex("", "")).toBe(false);
    expect(safeEqualHex("", A)).toBe(false);
    expect(safeEqualHex(A, "")).toBe(false);
  });

  test("values that are not hex at all are never equal", () => {
    expect(safeEqualHex("not hex", "not hex")).toBe(false);
    expect(safeEqualHex("zz", "zz")).toBe(false);
    expect(safeEqualHex(A, "z".repeat(64))).toBe(false);
  });

  // Buffer.from(x, "hex") stops at the first non-hex character, so the strings are checked first.
  test("values that start alike but are not hex to the end are not equal", () => {
    expect(safeEqualHex("abzz", "abyy")).toBe(false);
  });

  // Buffer.from(x, "hex") drops a trailing half byte, so "abc" and "abd" would both become <ab>.
  test("hex strings of odd length that differ in the last character are not equal", () => {
    expect(safeEqualHex("abc", "abd")).toBe(false);
  });
});
