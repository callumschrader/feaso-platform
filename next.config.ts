import { execSync } from "node:child_process";
import type { NextConfig } from "next";

/** The commit this build is from, sent with feedback. Vercel gives it; otherwise Git does. */
function commit(): string {
  const given = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (given) return given.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "unknown";
  } catch {
    return "unknown";
  }
}

const nextConfig: NextConfig = {
  env: { APP_COMMIT: commit() },
  cacheComponents: true,
  partialPrefetching: true,
  // Draws BYDA plan pages (D4) and reads council PDFs' own text (D5c). Kept out of the bundle, with its WebAssembly file, which the tracer can't see.
  serverExternalPackages: ["@hyzyla/pdfium"],
  outputFileTracingIncludes: { "/sites/*/prior": ["./node_modules/@hyzyla/pdfium/**/*"], "/admin/councils/*": ["./node_modules/@hyzyla/pdfium/**/*"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
