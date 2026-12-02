import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/*
 * Keys, session tokens and the hashes we store for them.
 *
 * Nothing secret is ever stored: a person's key is kept as an HMAC, a
 * session token as a SHA-256 digest, and an IP address (for the entry rate
 * limit) as an HMAC. All hashes are lowercase hex.
 */

/** RFC 4648 base32 alphabet, lowercase. */
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/**
 * A generated key is 7 groups of 4 base32 characters: 28 characters, 5 bits
 * each, 140 random bits. (The plan asks for 128 random bits; four groups of
 * four would only hold 80.)
 */
export const KEY_GROUPS = 7;
export const KEY_GROUP_SIZE = 4;
const KEY_CHARS = KEY_GROUPS * KEY_GROUP_SIZE;

function group(chars: string): string {
  return chars.match(new RegExp(`.{${KEY_GROUP_SIZE}}`, "g"))!.join("-");
}

/** A new random key, e.g. `k7dm-2xqp-5fha-w3nt-b6ye-r4cz-m7vs`. */
export function generateKey(): string {
  // Each byte is masked to its low 5 bits, so every character is uniform.
  const bytes = randomBytes(KEY_CHARS);
  let chars = "";
  for (const byte of bytes) chars += BASE32[byte & 31];
  return group(chars);
}

/**
 * The form of a key that gets hashed. Whitespace around it is ignored. A
 * generated key may be typed in any letter case, with or without the dashes
 * or spaces; any other key (such as the owner's own) must match exactly.
 */
export function canonicalKey(input: string): string {
  const trimmed = input.normalize("NFKC").trim();
  const compact = trimmed.toLowerCase().replace(/[\s-]/g, "");
  if (compact.length === KEY_CHARS && /^[a-z2-7]+$/.test(compact)) {
    return group(compact);
  }
  return trimmed;
}

function hmac(message: string): string {
  return createHmac("sha256", env.SESSION_PEPPER).update(message, "utf8").digest("hex");
}

/** HMAC-SHA256 of a person's key with the pepper. Stored as `people.key_hash`. */
export function hashKey(key: string): string {
  return hmac(canonicalKey(key));
}

/** HMAC of an IP address, so the address itself is never stored. */
export function hashIp(ip: string): string {
  return hmac(`ip:${ip}`);
}

/** A new session token: 32 random bytes, base64url (43 characters). */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 of a session token. Stored as `sessions.token_hash`. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const HEX = /^[0-9a-f]+$/i;

/** Compares two hex digests without leaking where they differ. */
export function safeEqualHex(a: string, b: string): boolean {
  // Buffer.from(x, "hex") silently drops anything from the first non-hex
  // character on, so the strings are checked before they are decoded.
  if (a.length === 0 || a.length !== b.length || a.length % 2 !== 0) return false;
  if (!HEX.test(a) || !HEX.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
