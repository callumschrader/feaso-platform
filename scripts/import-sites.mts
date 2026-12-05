/**
 * One-off: import the sites exported from the current tool into JAC Projects.
 *
 *   npm run import:sites -- --env <file> --project <ref> --owner-email <addr> [--apply]
 *
 * Reads docs/import/*.json and docs/import/corrections.json (both git-ignored,
 * never committed). Without --apply it is a DRY RUN: it validates everything,
 * shows what would be written and changes nothing.
 *
 * Safety:
 *  - Refuses unless --project matches the project in the env file.
 *  - The owner must be an Admin of JAC Projects; they become created_by.
 *  - Every file is validated before anything is written.
 *  - Refuses to write while any correction is still marked pending.
 *  - Never overwrites: sites already imported are skipped (fixed ids).
 *  - A site that fails partway is removed again.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { checkExisting, importPlan } from "../src/lib/import/apply.ts";
import { parseCorrections, planImport, type ImportPlan } from "../src/lib/import/legacy-site.ts";

const JAC_PROJECTS_ORG_ID = "a1ac0000-0000-4000-8000-000000000001";
const IMPORT_DIR = "docs/import";
const CORRECTIONS = "corrections.json";

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    env: { type: "string" },
    project: { type: "string" },
    "owner-email": { type: "string" },
    apply: { type: "boolean", default: false },
  },
});
if (!values.env || !values.project || !values["owner-email"]) {
  fail("Usage: npm run import:sites -- --env <file> --project <ref> --owner-email <address> [--apply]");
}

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
const mode = values.apply ? "APPLY" : "DRY RUN (nothing will be written)";
console.log(`\nProject: ${ref}\nMode:    ${mode}`);

// --- Owner: an Admin of JAC Projects
const ownerEmail = values["owner-email"].trim().toLowerCase();
let ownerId: string | undefined;
for (let page = 1; page <= 20 && !ownerId; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
  if (error) fail(`Couldn't list users: ${error.message}`);
  ownerId = data.users.find((u) => u.email?.toLowerCase() === ownerEmail)?.id;
  if (data.users.length < 200) break;
}
if (!ownerId) fail("No account with that owner email in this project.");
const { data: ownerRow, error: ownerError } = await db
  .from("memberships")
  .select("role")
  .eq("org_id", JAC_PROJECTS_ORG_ID)
  .eq("user_id", ownerId)
  .maybeSingle();
if (ownerError) fail(`Couldn't read memberships: ${ownerError.message}`);
if (ownerRow?.role !== "admin") fail("The owner must be an Admin of JAC Projects.");
console.log("Owner:   found, Admin of JAC Projects");

// --- Read and plan every file before writing anything
if (!existsSync(IMPORT_DIR)) fail(`${IMPORT_DIR}/ not found.`);
const correctionsPath = join(IMPORT_DIR, CORRECTIONS);
const corrections = parseCorrections(existsSync(correctionsPath) ? JSON.parse(readFileSync(correctionsPath, "utf8")) : null);
const files = readdirSync(IMPORT_DIR).filter((f) => f.endsWith(".json") && f !== CORRECTIONS).sort();
if (!files.length) fail(`No exports in ${IMPORT_DIR}/.`);

const plans: { file: string; plan: ImportPlan }[] = [];
const problems: string[] = [];
for (const file of files) {
  try {
    const raw = JSON.parse(readFileSync(join(IMPORT_DIR, file), "utf8"));
    plans.push({ file, plan: planImport(raw, { orgId: JAC_PROJECTS_ORG_ID, ownerId }, corrections) });
  } catch (error) {
    problems.push(`${file}:\n  ${(error as Error).message.split("\n").join("\n  ")}`);
  }
}
const unusedCorrections = Object.keys(corrections).filter((id) => !plans.some((p) => p.plan.legacyId === id));
if (unusedCorrections.length) problems.push(`${CORRECTIONS}: no export for ${unusedCorrections.join(", ")}`);
if (problems.length) fail(`Validation failed. Nothing was written.\n\n${problems.join("\n\n")}`);

// --- Report
const money = (n: unknown) => (typeof n === "number" ? `$${n.toLocaleString("en-AU")}` : "—");
const pending: string[] = [];
for (const { file, plan } of plans) {
  const existing = await checkExisting(db, plan);
  const state = existing === "new" ? "NEW" : existing === "imported" ? "ALREADY IMPORTED (skip)" : `CONFLICT: ${existing.conflict}`;
  if (typeof existing === "object") problems.push(`${file}: ${existing.conflict}`);
  const s = plan.site;
  const controls = s.controls as Record<string, { value: number; accepted: boolean }>;
  const checks = Object.values(s.checks as Record<string, { s: string }>);
  const tally = (status: string) => checks.filter((c) => c.s === status).length;
  const inputs = plan.scenario.inputs as Record<string, unknown>;
  console.log(`\n── ${file} → ${plan.label}   [${state}]`);
  console.log(`   site      ${s.address} · ${s.zone} · ${s.permissibility} · ${s.site_area_m2} m², frontage ${s.frontage_m} m`);
  console.log(`             status ${s.status}, research ${s.research_status}, visibility ${s.visibility}, Lot/DP ${s.lot_dp ?? "—"}`);
  console.log(`   controls  ${Object.entries(controls).map(([k, c]) => `${k} ${c.value}${c.accepted ? "" : " (not accepted)"}`).join(", ")}`);
  console.log(`   checks    ${checks.length} items: ${tally("Clear / complies")} clear, ${tally("Needs review")} needs review, ${tally("Issue")} issue, ${tally("N/A")} n/a, ${tally("")} not checked`);
  console.log(`   scenario  "${plan.scenario.name}" (${plan.scenario.mode}), ${Object.keys(inputs).length} inputs, purchase ${money(inputs.purchase)}, price override ${money(inputs.priceOverride)}`);
  console.log(`   research  ${plan.research ? `1 run, ${(plan.research.step_claude as { sources: unknown[] }).sources.length} sources, dated ${plan.research.started_at}` : "none"}`);
  console.log(`   sales     ${plan.sales.length} comparable sales`);
  if (plan.corrected.length) console.log(`   corrected ${plan.corrected.join("; ")}`);
  for (const p of plan.pending) {
    console.log(`   PENDING   ${p}`);
    pending.push(`${plan.label}: ${p}`);
  }
}

const total = (f: (p: ImportPlan) => number) => plans.reduce((n, { plan }) => n + f(plan), 0);
console.log(
  `\nTotal: ${plans.length} sites, ${plans.length} scenarios, ${total((p) => (p.research ? 1 : 0))} research runs, ${total((p) => p.sales.length)} sales.`,
);

if (problems.length) fail(`Can't import:\n${problems.join("\n")}`);
if (!values.apply) {
  if (pending.length) console.log(`\nStill pending (apply will refuse until resolved):\n- ${pending.join("\n- ")}`);
  console.log("\nDry run only. Nothing was written.\n");
  process.exit(0);
}
if (pending.length) fail(`Pending corrections must be resolved first. Nothing was written.\n- ${pending.join("\n- ")}`);

// --- Write, one site at a time
let failed = 0;
for (const { file, plan } of plans) {
  try {
    const res = await importPlan(db, plan);
    console.log(res.status === "created"
      ? `✔ ${file}: created (${res.counts.scenarios} scenario, ${res.counts.research} research run, ${res.counts.sales} sales)`
      : `• ${file}: skipped, ${res.reason}`);
  } catch (error) {
    failed++;
    console.error(`✖ ${file}: ${(error as Error).message}`);
  }
}
if (failed) fail(`${failed} site(s) failed. The others are unaffected.`);
console.log("\nDone.\n");
