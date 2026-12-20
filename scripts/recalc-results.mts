/**
 * Recalculates the stored results (scenarios.results) of every site in an
 * organisation, e.g. after the import or an engine version change.
 *
 *   npm run recalc:results -- --env <file> --project <ref> [--org <uuid>] [--list-only] [--apply]
 *
 * Without --apply it is a DRY RUN: it calculates everything, shows what would
 * change and writes nothing. Only missing or out-of-date results are written.
 * Uses the secret key (sees every sale, including licensed ones). Each write
 * is recorded in the audit log by the database trigger (user: none).
 *
 * --list-only (A3) writes only the Sites list's saved count and recommended
 * pathway. Every other saved value stays exactly as it is, even on results
 * that are out of date: each site's verdict, margin and max offer are shown
 * before and after, and the run stops if anything else would change.
 *
 * Safety: refuses unless --project matches the project in the env file.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { applyRecalc, figuresKey, planRecalc, type RecalcRow } from "../src/lib/sites/recalc.ts";
import { readStoredResults, verdictFor } from "../src/lib/sites/results.ts";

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
    "list-only": { type: "boolean", default: false },
  },
});
if (!values.env || !values.project) fail("Usage: npm run recalc:results -- --env <file> --project <ref> [--org <uuid>] [--list-only] [--apply]");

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

type Saved = { id: string; mode: string; results: unknown };
/** Every saved result as the database holds it now. */
async function saved(): Promise<Map<string, Saved>> {
  const r = await db.from("scenarios").select("id, mode, results").eq("org_id", values.org!).limit(1000);
  if (r.error) fail(`Can't read the saved results: ${r.error.code}`);
  return new Map((r.data as Saved[]).map((x) => [x.id, x]));
}
const figures = (x: Saved | undefined) => {
  const r = readStoredResults(x?.results);
  return `${(r && verdictFor(r.summary, x!.mode)) ?? "—"} · ${pct(r?.summary?.marginOnCost)} · ${money(r?.summary?.residualLandValue)}`;
};
/** Before and after, per site; stops if anything but the list block differs. */
function compare(rows: RecalcRow[], before: Map<string, Saved>, after: Map<string, Saved>) {
  console.table(
    rows
      .filter((r) => r.scenarioId)
      .map((r) => {
        const [b, a] = [before.get(r.scenarioId!), after.get(r.scenarioId!)];
        return { site: r.siteName, "before (verdict · margin · max offer)": figures(b), after: figures(a), "all other values": figuresKey(b?.results) === figuresKey(a?.results) ? "identical" : "CHANGED", "to resolve": r.toResolve ?? "—", recommended: r.recommended ?? "—" };
      }),
  );
  const moved = [...before].filter(([id, b]) => figuresKey(b.results) !== figuresKey(after.get(id)?.results));
  if (moved.length) fail(`${moved.length} result(s) differ in more than the list block.`);
  console.log(`✔ ${before.size} saved result(s) compared: verdict, margin, max offer and every other value identical.`);
}

const listOnly = values["list-only"];
const before = listOnly ? await saved() : new Map<string, Saved>();
const plan = await planRecalc(db, values.org, new Date(), { listOnly });
show(plan.rows);
if (listOnly) {
  const planned = new Map(before);
  for (const w of plan.writes) planned.set(w.scenarioId, { ...before.get(w.scenarioId)!, results: w.results });
  compare(plan.rows, before, planned);
}
console.log(`\n${plan.writes.length} to write, ${plan.rows.filter((r) => r.action === "unchanged").length} already current.`);

if (!values.apply) {
  console.log("\nDry run: nothing was written. Re-run with --apply to write.\n");
  process.exit(0);
}

const { written, changedMeanwhile } = await applyRecalc(db, plan);
console.log(`\n✔ Wrote ${written} result(s).`);
if (changedMeanwhile.length) console.log(`  Skipped ${changedMeanwhile.length} that changed while this ran; run again to pick them up.`);

if (listOnly) {
  console.log("\nAs the database now holds them:");
  compare(plan.rows, before, await saved());
}
const check = await planRecalc(db, values.org, new Date(), { listOnly });
const left = check.writes.length;
console.log(left ? `\n✖ ${left} still out of date after writing.` : "\n✔ Check: every site's results are current.");
process.exit(left ? 1 : 0);
