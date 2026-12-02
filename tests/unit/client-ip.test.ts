import { describe, expect, test } from "vitest";
import { clientIp, countryCode } from "@/lib/api/client-ip";

const ip = (headers: Record<string, string>) => clientIp(new Headers(headers));
const country = (headers: Record<string, string>) => countryCode(new Headers(headers));

describe("clientIp: the caller's address, used only to key the entry rate limit", () => {
  test("is the address in x-real-ip, which the platform sets", () => {
    expect(ip({ "x-real-ip": "203.0.113.9" })).toBe("203.0.113.9");
    expect(ip({ "x-real-ip": "2001:db8::1" })).toBe("2001:db8::1");
  });

  test("prefers x-real-ip over x-forwarded-for", () => {
    expect(ip({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.9" })).toBe("203.0.113.9");
    expect(ip({ "x-forwarded-for": "203.0.113.7, 10.0.0.1", "x-real-ip": "203.0.113.9" })).toBe("203.0.113.9");
  });

  test("falls back to x-forwarded-for when x-real-ip is missing or empty", () => {
    expect(ip({ "x-forwarded-for": "203.0.113.7" })).toBe("203.0.113.7");
    expect(ip({ "x-forwarded-for": "2001:db8::1" })).toBe("2001:db8::1");
    expect(ip({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "" })).toBe("203.0.113.7");
    expect(ip({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "   " })).toBe("203.0.113.7");
  });

  test("of x-forwarded-for it takes the first address when proxies appended their own", () => {
    expect(ip({ "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" })).toBe("203.0.113.7");
  });

  test("is trimmed", () => {
    expect(ip({ "x-forwarded-for": "  203.0.113.7  ,10.0.0.1" })).toBe("203.0.113.7");
    expect(ip({ "x-real-ip": " 203.0.113.9 " })).toBe("203.0.113.9");
  });

  test('is "unknown" when no header names an address, so such callers share one limit', () => {
    expect(ip({})).toBe("unknown");
    expect(ip({ "x-forwarded-for": "", "x-real-ip": "" })).toBe("unknown");
    expect(ip({ "x-forwarded-for": " , 10.0.0.1" })).toBe("unknown");
    expect(ip({ forwarded: "for=203.0.113.7" })).toBe("unknown");
  });
});

describe("countryCode: where the request came from, as the platform reports it", () => {
  test("is the two-letter code in x-vercel-ip-country, in capitals", () => {
    expect(country({ "x-vercel-ip-country": "DE" })).toBe("DE");
    expect(country({ "x-vercel-ip-country": "us" })).toBe("US");
    expect(country({ "x-vercel-ip-country": " fr " })).toBe("FR");
  });

  test("is null when the header is absent, as in local development", () => {
    expect(country({})).toBeNull();
    expect(country({ "x-vercel-ip-country": "" })).toBeNull();
  });

  test("is null for anything that is not a two-letter code", () => {
    for (const value of ["DEU", "D", "D1", "12", "D E", "de-DE", "<b>", "unknown"]) {
      expect(country({ "x-vercel-ip-country": value })).toBeNull();
    }
  });

  test("reads no other header", () => {
    expect(country({ "cf-ipcountry": "DE", "x-country": "DE", "accept-language": "de-DE" })).toBeNull();
  });
});
