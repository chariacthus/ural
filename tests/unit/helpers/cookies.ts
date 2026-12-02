/*
 * A stand-in for the cookie store that `cookies()` from next/headers gives a
 * Route Handler. Next.js only provides the real one while it handles a
 * request, so tests that call handlers directly mock next/headers:
 *
 *   const browser = vi.hoisted(() => ({ cookies: undefined as CookieJar | undefined }));
 *   vi.mock("next/headers", () => ({ cookies: async () => browser.cookies }));
 *   beforeEach(() => { browser.cookies = new CookieJar(); });
 */

export type CookieOptions = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none" | boolean;
  path?: string;
  maxAge?: number;
  expires?: Date;
  domain?: string;
};

export type WrittenCookie = { name: string; value: string; options: CookieOptions };

export class CookieJar {
  /** Cookies the handler set: what the response would carry as Set-Cookie. */
  readonly written: WrittenCookie[] = [];
  /** Names of the cookies the handler told the browser to drop. */
  readonly deleted: string[] = [];
  private readonly sent: Map<string, string>;

  /** `sent` are the cookies the browser sends along with the request. */
  constructor(sent: Record<string, string> = {}) {
    this.sent = new Map(Object.entries(sent));
  }

  get(name: string): { name: string; value: string } | undefined {
    const value = this.sent.get(name);
    return value === undefined ? undefined : { name, value };
  }

  has(name: string): boolean {
    return this.sent.has(name);
  }

  set(name: string, value: string, options: CookieOptions = {}): void {
    this.written.push({ name, value, options });
    // As in Next.js, a cookie set during the request is visible to later reads.
    this.sent.set(name, value);
  }

  delete(name: string): void {
    this.deleted.push(name);
    this.sent.delete(name);
  }

  /** The cookie the handler set under this name, if it set one. */
  writtenCookie(name: string): WrittenCookie | undefined {
    return this.written.findLast((cookie) => cookie.name === name);
  }
}
