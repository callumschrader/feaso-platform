/**
 * Database (RLS) tests against the STAGING Supabase project.
 * Run with `npm run test:db`. Reads credentials from .env.test.local only.
 * Refuses to start if the configured project is production.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";
import { assertNotProduction, projectRefFromUrl } from "./src/lib/supabase/project-ref";

function readEnvFile(name: string): Record<string, string> {
  const path = fileURLToPath(new URL(`./${name}`, import.meta.url));
  if (!existsSync(path)) return {};
  return parseEnv(readFileSync(path, "utf8")) as Record<string, string>;
}

const testEnv = readEnvFile(".env.test.local");
const prodEnv = readEnvFile(".env.local");

if (Object.keys(testEnv).length === 0) {
  throw new Error("Refusing to run: .env.test.local not found. Copy .env.test.example and fill in the STAGING values.");
}

assertNotProduction({
  testUrl: testEnv.NEXT_PUBLIC_SUPABASE_URL,
  declaredStagingRef: testEnv.SUPABASE_STAGING_PROJECT_REF,
  productionRefs: [projectRefFromUrl(prodEnv.NEXT_PUBLIC_SUPABASE_URL), testEnv.SUPABASE_PRODUCTION_PROJECT_REF],
});

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    setupFiles: ["./tests/no-paid-api.ts"],
    include: ["tests/db/**/*.test.ts"],
    env: {
      ...testEnv,
      SUPABASE_PRODUCTION_PROJECT_REF_FROM_ENV_LOCAL:
        projectRefFromUrl(prodEnv.NEXT_PUBLIC_SUPABASE_URL) ?? "",
    },
    fileParallelism: false,
    // Some tests make 400 requests over the internet, and a slow patch lasts 20 s or more. A real hang still fails.
    testTimeout: 90_000,
    hookTimeout: 120_000,
  },
});
