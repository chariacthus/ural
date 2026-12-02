import { describe, expect, test } from "vitest";
import { isSameOrigin } from "@/lib/api/origin";

/*
 * Behind Vercel's proxy the URL a handler sees is not the one the browser
 * typed, so only the headers count. The URL below is deliberately a host
 * that appears in no header.
 */
function request(method: string, headers: Record<string, string> = {}): Request {
  return new Request("http://handler.invalid/api/thing", { method, headers });
}

const OURS = { host: "ural.test", origin: "https://ural.test" };

describe("isSameOrigin (PLAN.md 7.1: check the Origin header on all POST routes)", () => {
  describe("requests that change something", () => {
    test.each(["POST", "PUT", "PATCH", "DELETE"])("%s from our own page is allowed", (method) => {
      expect(isSameOrigin(request(method, OURS))).toBe(true);
    });

    test.each(["POST", "PUT", "PATCH", "DELETE"])("%s from another site is refused", (method) => {
      const headers = { host: "ural.test", origin: "https://evil.example" };
      expect(isSameOrigin(request(method, headers))).toBe(false);
    });

    test("a look-alike host is another site", () => {
      for (const origin of [
        "https://app.ural.test",
        "https://ural.test.evil.example",
        "https://evil-ural.test",
        "https://ural.tes",
      ]) {
        expect(isSameOrigin(request("POST", { host: "ural.test", origin }))).toBe(false);
      }
    });

    test("a request without an Origin header is refused", () => {
      expect(isSameOrigin(request("POST", { host: "ural.test" }))).toBe(false);
      expect(isSameOrigin(request("POST", { host: "ural.test", origin: "" }))).toBe(false);
    });

    test('the opaque origin "null" is refused', () => {
      // Sent by sandboxed frames, file: pages and some redirects.
      expect(isSameOrigin(request("POST", { host: "ural.test", origin: "null" }))).toBe(false);
      expect(isSameOrigin(request("POST", { host: "null", origin: "null" }))).toBe(false);
    });

    test("an Origin that is not a URL is refused", () => {
      for (const origin of ["ural.test", "//ural.test", "not a url", "https://", "https//ural.test"]) {
        expect(isSameOrigin(request("POST", { host: "ural.test", origin }))).toBe(false);
      }
    });

    test("a request without any host header is refused", () => {
      expect(isSameOrigin(request("POST", { origin: "https://ural.test" }))).toBe(false);
    });

    test("host names are compared without regard to letter case", () => {
      expect(isSameOrigin(request("POST", { host: "URAL.Test", origin: "https://ural.test" }))).toBe(true);
      expect(isSameOrigin(request("POST", { host: "ural.test", origin: "HTTPS://URAL.TEST" }))).toBe(true);
    });
  });

  describe("ports", () => {
    test("the same host and port is the same origin", () => {
      const headers = { host: "localhost:3000", origin: "http://localhost:3000" };
      expect(isSameOrigin(request("POST", headers))).toBe(true);
    });

    test("another port on the same host is another origin", () => {
      expect(
        isSameOrigin(request("POST", { host: "localhost:3000", origin: "http://localhost:3001" })),
      ).toBe(false);
      expect(
        isSameOrigin(request("POST", { host: "ural.test", origin: "https://ural.test:8443" })),
      ).toBe(false);
      expect(
        isSameOrigin(request("POST", { host: "ural.test:8443", origin: "https://ural.test" })),
      ).toBe(false);
    });

    test("the scheme's default port may be left out or spelled out", () => {
      expect(
        isSameOrigin(request("POST", { host: "ural.test", origin: "https://ural.test:443" })),
      ).toBe(true);
    });
  });

  describe("x-forwarded-host: the host the browser addressed, as a proxy reports it", () => {
    test("it is used instead of Host", () => {
      const proxied = { host: "10.0.0.5:3000", "x-forwarded-host": "ural.test" };
      expect(isSameOrigin(request("POST", { ...proxied, origin: "https://ural.test" }))).toBe(true);
      expect(isSameOrigin(request("POST", { ...proxied, origin: "http://10.0.0.5:3000" }))).toBe(false);
    });

    test("of a comma-separated list, only the first value counts", () => {
      const proxied = { host: "10.0.0.5:3000", "x-forwarded-host": "ural.test, edge.proxy.example" };
      expect(isSameOrigin(request("POST", { ...proxied, origin: "https://ural.test" }))).toBe(true);
      expect(
        isSameOrigin(request("POST", { ...proxied, origin: "https://edge.proxy.example" })),
      ).toBe(false);
    });

    test("the first value is trimmed and compared without regard to letter case", () => {
      const headers = { "x-forwarded-host": "  URAL.test ,other.example", origin: "https://ural.test" };
      expect(isSameOrigin(request("POST", headers))).toBe(true);
    });

    test("an empty value falls back to Host", () => {
      const headers = { host: "ural.test", "x-forwarded-host": "", origin: "https://ural.test" };
      expect(isSameOrigin(request("POST", headers))).toBe(true);
    });
  });

  describe("Sec-Fetch-Site: what the browser itself says about the request", () => {
    test("same-origin with a matching Origin is allowed", () => {
      expect(isSameOrigin(request("POST", { ...OURS, "sec-fetch-site": "same-origin" }))).toBe(true);
    });

    test.each(["cross-site", "same-site", "none"])(
      "%s is refused even when the Origin header matches",
      (site) => {
        expect(isSameOrigin(request("POST", { ...OURS, "sec-fetch-site": site }))).toBe(false);
      },
    );

    test("same-origin does not replace the Origin check", () => {
      const claim = { host: "ural.test", "sec-fetch-site": "same-origin" };
      expect(isSameOrigin(request("POST", claim))).toBe(false);
      expect(isSameOrigin(request("POST", { ...claim, origin: "https://evil.example" }))).toBe(false);
    });
  });

  describe("requests that only read", () => {
    test.each(["GET", "HEAD", "OPTIONS"])("%s is always allowed", (method) => {
      expect(isSameOrigin(request(method))).toBe(true);
      expect(isSameOrigin(request(method, { host: "ural.test" }))).toBe(true);
      expect(
        isSameOrigin(
          request(method, {
            host: "ural.test",
            origin: "https://evil.example",
            "sec-fetch-site": "cross-site",
          }),
        ),
      ).toBe(true);
    });
  });
});
