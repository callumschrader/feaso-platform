/**
 * Backfills research sales stored with no distance (the bug fixed in
 * research improvements part 1), using the fixed placement: the sale's own
 * address on the NSW address register, else the parent lot of a lettered
 * address. Writes ONLY distance_m, distance_basis and (when the register
 * matched the sale's own address) the address key.
 *
 *   npm run backfill:distances -- --env <file> --project <ref> [--org <uuid>] [--apply]
 *
 * Without --apply it is a DRY RUN: it looks every sale up (free public NSW
 * service), shows what would be written and writes nothing. Uses the secret
 * key. Each write is recorded in the audit log by the database trigger (user:
 * none) and guarded by the row's updated_at.
 *
 * Safety: refuses unless --project matches the project in the env file.
 * Production only with the owner's approval in the current chat.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import type { FetchFn } from "../src/lib/planning/arcgis.ts";
import { applyDistanceBackfill, planDistanceBackfill } from "../src/lib/sites/backfill-distances.ts";

const JAC_PROJECTS_ORG_ID = "a1ac0000-0000-4000-8000-000000000001";

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    env: { type: "string" },
    project: { type: "string" },
    org: { type: "string", default: JAC_PROJECTS_ORG_ID },
    apply: { type: "boolean", default: false },
  },
});
if (!values.env || !values.project) fail("Usage: npm run backfill:distances -- --env <file> --project <ref> [--org <uuid>] [--apply]");

let env: Record<string, string | undefined>;
try {
  env = parseEnv(readFileSync(values.env, "utf8"));
} catch {
  fail(`Can't read ${values.env}.`);
}
const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const secretKey = env.SUPABASE_SECRET_KEY?.trim();
if (!url || !secretKey) fail(`${values.env} needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.`);
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.(co|com|in)\/?$/.exec(url)?.[1];
if (!ref) fail(`NEXT_PUBLIC_SUPABASE_URL in ${values.env} is not a Supabase project URL.`);
if (ref !== values.project.trim().toLowerCase()) {
  fail(`--project ${values.project} doesn't match ${values.env}, which points at ${ref}. Nothing was changed.`);
}

const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
const org = await db.from("organisations").select("id, name").eq("id", values.org).maybeSingle();
if (org.error || !org.data) fail(`Organisation ${values.org} not found in ${ref}.`);

console.log(`Project ${ref} · ${org.data.name} · ${values.apply ? "APPLY" : "DRY RUN (nothing is written)"}\n`);

const live: FetchFn = async (u, init) => {
  const res = await fetch(u, { signal: init?.signal, cache: "no-store" });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text: async () => text };
};

const plan = await planDistanceBackfill(db, values.org, live);
console.table(
  plan.rows.map((r) => ({
    site: r.site,
    sale: r.address,
    outcome: r.outcome + (r.outcome === "not placed" && r.why ? ` (${r.why})` : ""),
    distance: r.distance === null ? "—" : `${r.distance} m`,
    basis: r.basis ?? "—",
    "new key": r.newKey ?? "",
  })),
);
console.log(`\n${plan.writes.length} to write; ${plan.rows.filter((r) => r.outcome === "not placed").length} not placed; ${plan.rows.filter((r) => r.outcome === "site not located").length} on sites with no point.`);

if (!values.apply) {
  console.log("\nDry run: nothing was written. Re-run with --apply to write.\n");
  process.exit(0);
}
const { written, changedMeanwhile } = await applyDistanceBackfill(db, plan);
console.log(`\nWritten: ${written}.${changedMeanwhile.length ? ` Changed since read (left alone): ${changedMeanwhile.length}.` : ""}\n`);
