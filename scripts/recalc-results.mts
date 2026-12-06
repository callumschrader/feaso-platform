/**
 * Recalculates the stored results (scenarios.results) of every site in an
 * organisation, e.g. after the import or an engine version change.
 *
 *   npm run recalc:results -- --env <file> --project <ref> [--org <uuid>] [--apply]
 *
 * Without --apply it is a DRY RUN: it calculates everything, shows what would
 * change and writes nothing. Only missing or out-of-date results are written.
 * Uses the secret key (sees every sale, including licensed ones). Each write
 * is recorded in the audit log by the database trigger (user: none).
 *
 * Safety: refuses unless --project matches the project in the env file.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { applyRecalc, planRecalc, type RecalcRow } from "../src/lib/sites/recalc.ts";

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
if (!values.env || !values.project) fail("Usage: npm run recalc:results -- --env <file> --project <ref> [--org <uuid>] [--apply]");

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

const money = (v: number | null | undefined) => (typeof v === "number" ? `$${Math.round(v).toLocaleString("en-AU")}` : "—");
const pct = (v: number | null | undefined) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "—");
const show = (rows: RecalcRow[]) =>
  console.table(
    rows.map((r) => ({
      site: r.siteName,
      action: r.action + (r.reason ? ` (${r.reason})` : ""),
      status: r.status ?? "",
      verdict: r.verdict ?? "—",
      profit: money(r.profit),
      "margin on cost": pct(r.marginOnCost),
    })),
  );

const plan = await planRecalc(db, values.org);
show(plan.rows);
console.log(`\n${plan.writes.length} to write, ${plan.rows.filter((r) => r.action === "unchanged").length} already current.`);

if (!values.apply) {
  console.log("\nDry run: nothing was written. Re-run with --apply to write.\n");
  process.exit(0);
}

const { written, changedMeanwhile } = await applyRecalc(db, plan);
console.log(`\n✔ Wrote ${written} result(s).`);
if (changedMeanwhile.length) console.log(`  Skipped ${changedMeanwhile.length} that changed while this ran; run again to pick them up.`);

const check = await planRecalc(db, values.org);
const left = check.writes.length;
console.log(left ? `\n✖ ${left} still out of date after writing.` : "\n✔ Check: every site's results are current.");
process.exit(left ? 1 : 0);
