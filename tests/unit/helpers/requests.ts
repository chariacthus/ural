import { NextRequest } from "next/server";

/*
 * Requests as the site's own pages would send them, for calling Route
 * Handlers directly (no server is running in these tests).
 */

export const SITE_HOST = "ural.test";
export const SITE_ORIGIN = `https://${SITE_HOST}`;

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Sent as the JSON body. */
  json?: unknown;
  /** Sent as the body exactly as given (for bodies that are not valid JSON). */
  rawBody?: string;
  /** The caller's address, as Vercel reports it in x-forwarded-for. */
  ip?: string;
  /** The Origin header. Defaults to our own site; `null` sends none. */
  origin?: string | null;
  headers?: Record<string, string>;
};

/** A request from our own pages, unless the options say otherwise. */
export function apiRequest(path: string, options: RequestOptions = {}): NextRequest {
  const { method = "GET", json, rawBody, ip, origin = SITE_ORIGIN } = options;

  const headers = new Headers({ host: SITE_HOST });
  // Browsers send Origin with every request that is not a GET or HEAD.
  if (origin !== null && method !== "GET") headers.set("origin", origin);
  if (ip) headers.set("x-forwarded-for", ip);

  let body: string | undefined;
  if (rawBody !== undefined) body = rawBody;
  else if (json !== undefined) body = JSON.stringify(json);
  if (body !== undefined) headers.set("content-type", "application/json");

  for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);

  return new NextRequest(`${SITE_ORIGIN}${path}`, { method, headers, body });
}

/** The second argument of a Route Handler: the route's dynamic segments. */
export function routeParams<P extends Record<string, string>>(params: P): { params: Promise<P> } {
  return { params: Promise.resolve(params) };
}

export const noParams = (): { params: Promise<Record<string, string>> } => routeParams({});
