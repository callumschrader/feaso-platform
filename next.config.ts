import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Draws BYDA plan pages (D4). Kept out of the bundle, with its WebAssembly file, which the tracer can't see.
  serverExternalPackages: ["@hyzyla/pdfium"],
  outputFileTracingIncludes: { "/sites/*/prior": ["./node_modules/@hyzyla/pdfium/**/*"] },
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
