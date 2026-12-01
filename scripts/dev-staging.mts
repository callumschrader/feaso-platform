/**
 * `npm run dev:staging`: runs the app against the STAGING Supabase project,
 * using .env.test.local. `node scripts/dev-staging.mts build|start` does the
 * same for a production build (e.g. when a dev server is already running). Values already in the environment win over
 * .env.local in Next.js, so the staging keys take effect.
 * Refuses to start unless the URL matches SUPABASE_STAGING_PROJECT_REF.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const env = parseEnv(readFileSync(".env.test.local", "utf8")) as Record<string, string | undefined>;
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "")?.[1];
const staging = env.SUPABASE_STAGING_PROJECT_REF?.trim();
const production = env.SUPABASE_PRODUCTION_PROJECT_REF?.trim();

if (!ref || ref !== staging || ref === production) {
  console.error("✖ .env.test.local must point at the staging project (SUPABASE_STAGING_PROJECT_REF), not production.");
  process.exit(1);
}

console.log(`Running against STAGING (${ref}).`);
const [first, ...rest] = process.argv.slice(2);
const args = first === "build" || first === "start" ? [first, ...rest] : ["dev", ...process.argv.slice(2)];
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", ...args], {
  stdio: "inherit",
  env: { ...process.env, ...env },
});
child.on("exit", (code) => process.exit(code ?? 0));
