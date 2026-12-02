import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/*
 * The Content Security Policy (PLAN.md section 10). The browser may only
 * load and contact this site itself: no third-party scripts, styles, fonts,
 * images, frames or requests.
 *
 * Why 'unsafe-inline' for scripts: Next.js writes small inline scripts into
 * every page, and their content differs per page, so they cannot be listed
 * by hash. A per-request nonce would work only if no page were prerendered.
 * The consequence: never put text from a model or a person into the page as
 * HTML (the Markdown renderer keeps raw HTML off).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  // The development server also needs eval.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  // No onclick="..." or onerror="..." attributes.
  "script-src-attr 'none'",
  // style="..." attributes (React, the intro) are allowed...
  "style-src 'self' 'unsafe-inline'",
  // ...but in production no inline <style> blocks.
  ...(isDev ? [] : ["style-src-elem 'self'"]),
  // data: and blob: for the pictures a person attaches and the intro's grain.
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  // The PDF reader's worker is one of this site's own files.
  "worker-src 'self'",
  "media-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Sites opened from a source chip are not told where the visitor came from.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // The microphone only for this site itself (voice input); no camera, no location.
  {
    key: "Permissions-Policy",
    value: "camera=(), geolocation=(), microphone=(self), on-device-speech-recognition=(self)",
  },
  // Strict-Transport-Security is sent by Vercel itself.
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
