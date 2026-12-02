import { NextRequest } from "next/server";
import { describe, expect, test, vi } from "vitest";
import {
  cookieOptions,
  FRESH_COOKIE,
  FRESH_MAX_AGE,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/auth/cookie";
import { tryToParsePath } from "next/dist/lib/try-to-parse-path";
import { config, proxy } from "@/proxy";

/*
 * PLAN.md 7.2, "never logged out": the session cookie lives 400 days (the
 * longest a browser allows) and is renewed whenever it is more than a day
 * old. A one-day marker cookie, ural_fresh, says whether that day has passed.
 */

const FOUR_HUNDRED_DAYS = 400 * 24 * 60 * 60;
const ONE_DAY = 24 * 60 * 60;
const TOKEN = "t".repeat(43);

function visit(cookies: Record<string, string>, path = "/api/usage"): NextRequest {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  return new NextRequest(`https://ural.test${path}`, { headers: cookie ? { cookie } : {} });
}

describe("the cookies (lib/auth/cookie.ts)", () => {
  test("the session cookie is called ural_session and lasts 400 days", () => {
    expect(SESSION_COOKIE).toBe("ural_session");
    expect(SESSION_MAX_AGE).toBe(FOUR_HUNDRED_DAYS);
  });

  test("the marker is called ural_fresh and lasts one day", () => {
    expect(FRESH_COOKIE).toBe("ural_fresh");
    expect(FRESH_MAX_AGE).toBe(ONE_DAY);
  });

  test("both are HttpOnly, SameSite=Lax and Path=/, with no Domain", () => {
    expect(cookieOptions(SESSION_MAX_AGE)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: FOUR_HUNDRED_DAYS,
    });
    expect(cookieOptions(SESSION_MAX_AGE)).not.toHaveProperty("domain");
  });

  test("both are Secure in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(cookieOptions(SESSION_MAX_AGE).secure).toBe(true);
  });
});

describe("proxy: renewing the session cookie", () => {
  test("a visit with a session cookie that was not renewed today renews it for 400 days", () => {
    const response = proxy(visit({ ural_session: TOKEN }));

    expect(response.cookies.get("ural_session")).toMatchObject({
      value: TOKEN,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: FOUR_HUNDRED_DAYS,
    });
  });

  test("the same visit sets the one-day marker", () => {
    const response = proxy(visit({ ural_session: TOKEN }));

    expect(response.cookies.get("ural_fresh")).toMatchObject({
      value: "1",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: ONE_DAY,
    });
  });

  test("the browser is sent both as Set-Cookie headers, Secure in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    const headers = proxy(visit({ ural_session: TOKEN })).headers.getSetCookie();

    expect(headers).toHaveLength(2);
    const session = headers.find((header) => header.startsWith(`ural_session=${TOKEN};`))!;
    expect(session).toMatch(/; Max-Age=34560000(;|$)/i);
    expect(session).toMatch(/; Path=\/(;|$)/i);
    expect(session).toMatch(/; HttpOnly(;|$)/i);
    expect(session).toMatch(/; Secure(;|$)/i);
    expect(session).toMatch(/; SameSite=lax(;|$)/i);
    expect(session).not.toMatch(/; Domain=/i);
    const marker = headers.find((header) => header.startsWith("ural_fresh=1;"))!;
    expect(marker).toMatch(/; Max-Age=86400(;|$)/i);
  });

  test("a visit within a day of the last renewal sets nothing", () => {
    const response = proxy(visit({ ural_session: TOKEN, ural_fresh: "1" }));

    expect(response.headers.getSetCookie()).toEqual([]);
  });

  test("a visit without a session cookie sets nothing: the proxy never signs anyone in", () => {
    expect(proxy(visit({})).headers.getSetCookie()).toEqual([]);
    expect(proxy(visit({ ural_fresh: "1" })).headers.getSetCookie()).toEqual([]);
    expect(proxy(visit({ some_other_cookie: TOKEN })).headers.getSetCookie()).toEqual([]);
  });

  test("it renews on any API request", () => {
    for (const path of ["/api/usage", "/api/admin/people", "/api/a/route/that/does/not/exist"]) {
      expect(proxy(visit({ ural_session: TOKEN }, path)).cookies.get("ural_session")?.value).toBe(TOKEN);
    }
  });

  test("it lets every request through: no redirect, no refusal", () => {
    const visits: Record<string, string>[] = [
      {},
      { ural_session: TOKEN },
      { ural_session: TOKEN, ural_fresh: "1" },
    ];
    for (const cookies of visits) {
      const response = proxy(visit(cookies, "/api/admin/people"));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      // How NextResponse.next() tells Next.js to carry on to the page.
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  });
});

describe("proxy: when it runs", () => {
  test("only for requests that have a session cookie and no marker", () => {
    expect(config.matcher).toHaveLength(1);
    expect(config.matcher[0].has).toEqual([{ type: "cookie", key: SESSION_COOKIE }]);
    expect(config.matcher[0].missing).toEqual([{ type: "cookie", key: FRESH_COOKIE }]);
  });

  test("on API requests only: a page or a file never carries a renewed cookie", () => {
    // The source is a path pattern; this is how Next.js itself turns it into a regular expression.
    const source = new RegExp(tryToParsePath(config.matcher[0].source).regexStr!);

    for (const path of ["/api/enter", "/api/usage", "/api/admin/people", "/api/admin/people/123"]) {
      expect(path).toMatch(source);
    }
    for (const path of [
      "/",
      "/admin",
      "/c/123",
      "/settings",
      "/apiary",
      "/ural-icon.svg",
      "/_next/static/chunks/main.js",
      "/_next/image",
    ]) {
      expect(path).not.toMatch(source);
    }
  });

  test("the matcher is written out literally, with the cookie names the code uses", () => {
    expect(config.matcher[0].source).toBe("/api/:path*");
    expect(SESSION_COOKIE).toBe("ural_session");
    expect(FRESH_COOKIE).toBe("ural_fresh");
  });
});
