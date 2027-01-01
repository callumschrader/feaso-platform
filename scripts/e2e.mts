/**
 * `npm run test:e2e`: the database tests INCLUDING the page-access tests,
 * against a production build of the app running on STAGING. The page tests
 * can't be skipped here: E2E_REQUIRED=1 makes them fail if the app isn't up.
 *
 *   npm run test:e2e                 build, start on :3100, run test:db, stop
 *   npm run test:e2e -- --no-build   reuse the last build
 *   npm run test:e2e -- tests/db/pages.test.ts   pass files/filters to vitest
 *
 * Refuses unless .env.test.local points at the staging project (not production).
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const PORT = 3100;
const BASE = `http://localhost:${PORT}`;

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const env = parseEnv(readFileSync(".env.test.local", "utf8")) as Record<string, string | undefined>;
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "")?.[1];
const staging = env.SUPABASE_STAGING_PROJECT_REF?.trim();
const production = env.SUPABASE_PRODUCTION_PROJECT_REF?.trim();
if (!ref || ref !== staging || ref === production) {
  fail(".env.test.local must point at the staging project (SUPABASE_STAGING_PROJECT_REF), not production.");
}

const args = process.argv.slice(2);
const noBuild = args.includes("--no-build");
const vitestArgs = args.filter((a) => a !== "--no-build");
// No Resend key either, so nothing is emailed. No Anthropic key in the app under test: the page tests never start a paid
// Claude call (research runs are seeded with a replayed Claude instead).
const appEnv = { ...process.env, ...env, NODE_ENV: "production", ANTHROPIC_API_KEY: "", RESEND_API_KEY: "" } as NodeJS.ProcessEnv;
const next = "node_modules/next/dist/bin/next";

async function up(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/login`, { redirect: "manual" });
    return res.status < 500;
  } catch {
    return false;
  }
}

function stop(child: ChildProcess) {
  if (child.exitCode !== null || !child.pid) return;
  // next start can run worker processes: stop the whole tree.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

if (await up()) fail(`Something is already running on port ${PORT}. Stop it first.`);

console.log(`Staging project ${ref}.`);
if (!noBuild) {
  console.log("Building the app against staging…");
  const build = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env: appEnv });
  if (build.status !== 0) fail("Build failed.");
}

console.log(`Starting the app on ${BASE}…`);
const server = spawn(process.execPath, [next, "start", "--port", String(PORT)], { stdio: ["ignore", "inherit", "inherit"], env: appEnv });
const cleanup = () => stop(server);
process.on("SIGINT", () => {
  cleanup();
  process.exit(130);
});

let ready = false;
for (let i = 0; i < 120 && !ready; i++) {
  if (server.exitCode !== null) break;
  ready = await up();
  if (!ready) await new Promise((r) => setTimeout(r, 500));
}
if (!ready) {
  cleanup();
  fail("The app didn't start.");
}

console.log("Running the database and page tests…");
const tests = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--config", "vitest.db.config.mts", ...vitestArgs], {
  stdio: "inherit",
  env: { ...process.env, E2E_BASE_URL: BASE, E2E_REQUIRED: "1" },
});
cleanup();
process.exit(tests.status ?? 1);
