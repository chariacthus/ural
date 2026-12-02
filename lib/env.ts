import "server-only";

/*
 * Server-side environment variables. Values are read lazily, at the moment
 * they are needed, so `next build` works without them and a missing value
 * fails loudly on first use instead of silently.
 *
 * Never import this file from a client component: `server-only` makes the
 * build fail if that happens.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const env = {
  get DATABASE_URL(): string {
    return required("DATABASE_URL");
  },

  /** Used to hash keys, session lookups and IP addresses. */
  get SESSION_PEPPER(): string {
    const value = required("SESSION_PEPPER");
    if (value.length < 32) {
      throw new Error("SESSION_PEPPER must be at least 32 characters");
    }
    return value;
  },

  /** Optional: only used to create the first admin person. */
  get OWNER_KEY(): string | undefined {
    return process.env.OWNER_KEY || undefined;
  },

  get OPENROUTER_API_KEY(): string {
    return required("OPENROUTER_API_KEY");
  },

  get TAVILY_API_KEY(): string {
    return required("TAVILY_API_KEY");
  },
};
