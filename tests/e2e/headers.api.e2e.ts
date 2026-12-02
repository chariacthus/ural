import { OWNER_KEY } from "./support/env";
import { enter, expect, test } from "./support/fixtures";

/*
 * Security headers and the web manifest (PLAN.md sections 2 and 10). No page
 * is opened: these are facts about the server's answers.
 */

const PATHS = ["/", "/settings", "/api/usage", "/ural-icon.svg", "/manifest.webmanifest", "/no-such-page"];

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((words) => words[0])
      .map(([name, ...values]) => [name, values]),
  );
}

test.describe("security headers (PLAN.md 10)", () => {
  for (const path of PATHS) {
    test(`${path} carries the Content Security Policy and its companions`, async ({ request }) => {
      const headers = (await request.get(path)).headers();

      expect(headers["content-security-policy"]).toContain("default-src 'self'");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["referrer-policy"]).toBe("same-origin");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(headers["x-powered-by"]).toBeUndefined();
    });
  }

  test("the answer to a key carries them too", async ({ request }) => {
    const headers = (await enter(request, OWNER_KEY)).headers();

    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
  });

  test("the policy names no other site and no wildcard: the browser may only talk to ural", async ({
    request,
  }) => {
    const policy = directives((await request.get("/")).headers()["content-security-policy"]);

    for (const [name, values] of policy) {
      for (const value of values) {
        expect(value, `${name} ${value}`).toMatch(/^('self'|'none'|'unsafe-inline'|data:|blob:)$/);
      }
    }
    expect(policy.get("connect-src")).toEqual(["'self'"]);
    expect(policy.get("font-src")).toEqual(["'self'"]);
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'none'"]);
    expect(policy.get("form-action")).toEqual(["'self'"]);
    // No eval in production, and no inline event handlers.
    expect(policy.get("script-src")).not.toContain("'unsafe-eval'");
    expect(policy.get("script-src-attr")).toEqual(["'none'"]);
  });

  test("camera and location are switched off; the microphone is for this site only", async ({ request }) => {
    const permissions = (await request.get("/")).headers()["permissions-policy"];

    expect(permissions).toContain("camera=()");
    expect(permissions).toContain("geolocation=()");
    expect(permissions).toContain("microphone=(self)");
  });
});

test.describe("the web manifest", () => {
  test("is called ural, opens the app on its own, and is dark", async ({ request }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();

    expect(manifest).toMatchObject({
      name: "ural",
      short_name: "ural",
      start_url: "/",
      display: "standalone",
      background_color: "#000000",
    });
  });

  test("every icon it lists is there", async ({ request }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    for (const icon of manifest.icons as { src: string; type: string }[]) {
      const response = await request.get(icon.src);
      expect(response.status(), icon.src).toBe(200);
      expect(response.headers()["content-type"]).toBe(icon.type);
    }
  });

  test("says nothing but the name: no description, no words", async ({ request }) => {
    const text = await (await request.get("/manifest.webmanifest")).text();

    expect(text.match(/[A-Za-z]{3,}/g)?.filter((word) => !/^(ural|name|short|start|url|display|standalone|background|color|theme|icons|src|sizes|type|image|png|icon|maskable|purpose|F0F)$/i.test(word))).toEqual([]);
  });
});
