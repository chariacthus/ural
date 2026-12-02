import "server-only";
import { connection, type NextRequest } from "next/server";
import type { z } from "zod";
import { getCurrentPerson, type CurrentPerson } from "@/lib/auth/session";
import { isSameOrigin } from "./origin";

/*
 * Every API route is built with `route()`, so the same checks always run in
 * the same order:
 *
 *   1. Origin: anything that is not a GET must come from our own pages.
 *   2. Access: "public", "person" (signed in) or "admin".
 *   3. Body: parsed as JSON and validated with a zod schema, if one is given.
 *
 * Failures answer with an empty body: 403 (origin), 401 (not signed in),
 * 404 (not an admin: the route does not exist for them), 400 (bad body),
 * 500 (unexpected). Errors are logged without request data.
 */

type Access = "public" | "person" | "admin";

type Context<A extends Access, B, P> = {
  request: NextRequest;
  params: P;
  body: B;
  person: A extends "public" ? null : CurrentPerson;
};

type Options<A extends Access, S extends z.ZodType | undefined> = {
  access: A;
  body?: S;
};

type BodyOf<S> = S extends z.ZodType ? z.infer<S> : undefined;

/** An empty response with just a status (and optional headers). */
export function empty(status: number, headers?: HeadersInit): Response {
  return new Response(null, { status, headers });
}

/** A JSON response that is never cached. */
export function json(data: unknown, init?: { status?: number; headers?: HeadersInit }): Response {
  return Response.json(data, {
    status: init?.status,
    headers: { "cache-control": "no-store", ...init?.headers },
  });
}

/**
 * Logs that a route failed, without anything that could hold a secret or a
 * message: only the method, the path, and the error's name and code.
 */
function logFailure(request: Request, error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  const code = (error as { code?: unknown } | null)?.code;
  const path = new URL(request.url).pathname;
  console.error(
    `[ural] ${request.method} ${path} failed: ${name}${typeof code === "string" ? ` (${code})` : ""}`,
  );
}

export function route<
  A extends Access,
  S extends z.ZodType | undefined = undefined,
  P = Record<string, string>,
>(
  options: Options<A, S>,
  handler: (context: Context<A, BodyOf<S>, P>) => Promise<Response> | Response,
) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    try {
      // Always answer at request time: Next.js would otherwise run a GET
      // handler during the build and freeze its result as a static file.
      await connection();

      if (!isSameOrigin(request)) return empty(403);

      let person: CurrentPerson | null = null;
      if (options.access !== "public") {
        person = await getCurrentPerson();
        if (!person) return empty(401);
        if (options.access === "admin" && !person.isAdmin) return empty(404);
      }

      let body: unknown = undefined;
      if (options.body) {
        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return empty(400);
        }
        const parsed = options.body.safeParse(raw);
        if (!parsed.success) return empty(400);
        body = parsed.data;
      }

      return await handler({
        request,
        params: await context.params,
        body: body as BodyOf<S>,
        person: person as Context<A, BodyOf<S>, P>["person"],
      });
    } catch (error) {
      logFailure(request, error);
      return empty(500);
    }
  };
}
