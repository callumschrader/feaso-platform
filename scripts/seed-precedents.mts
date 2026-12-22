/**
 * Seeds the precedents table (Package C2b) from docs/research/precedents/seed.json.
 *
 *   npm run seed:precedents -- --env <file> --project <ref> [--org <uuid>] [--apply]
 *
 * Without --apply it is a DRY RUN: it shows every row it would insert and
 * writes nothing. Rows whose DA number is already on file are skipped, so it
 * can run again safely. Uses the secret key; each insert is recorded in the
 * audit log by the database trigger (user: none).
 *
 * Safety: refuses unless --project matches the project in the env file.
 * Production only with the owner's approval in the current chat.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { lotsText, streetText } from "../src/lib/precedents/precedents.ts";
import { planSeed } from "../src/lib/precedents/seed.ts";

const JAC_PROJECTS_ORG_ID = "a1ac0000-0000-4000-8000-000000000001";
const SEED = new URL("../docs/research/precedents/seed.json", import.meta.url);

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
if (!values.env || !values.project) fail("Usage: npm run seed:precedents -- --env <file> --project <ref> [--org <uuid>] [--apply]");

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
if (ref !== values.project.trim().toLowerCase()) fail(`--project ${values.project} doesn't match ${values.env}, which points at ${ref}. Nothing was changed.`);

const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
const org = await db.from("organisations").select("id, name").eq("id", values.org).maybeSingle();
if (org.error || !org.data) fail(`Organisation ${values.org} not found in ${ref}.`);

const existing = await db.from("precedents").select("da_number").eq("org_id", values.org);
if (existing.error) fail(`Can't read precedents: ${existing.error.message}`);

const plan = planSeed(JSON.parse(readFileSync(SEED, "utf8")), existing.data.flatMap((r) => (r.da_number ? [r.da_number] : [])));
if (plan.issues.length) fail(`The seed file has problems:\n  ${plan.issues.join("\n  ")}`);

console.log(`Project ${ref} · ${org.data.name} · ${values.apply ? "APPLY" : "DRY RUN (nothing is written)"}\n`);
console.table(
  plan.insert.map((p) => ({
    address: p.address,
    street: streetText(p.street_key),
    DA: p.da_number ?? "—",
    route: p.route,
    pathway: p.pathway ?? "—",
    decided: p.decided ?? "—",
    months: p.months_to_decide ?? "—",
    parent: [p.site_area_m2 !== null ? `${p.approx ? "~" : ""}${p.site_area_m2} m²` : null, p.frontage_m !== null ? `${p.approx ? "~" : ""}${p.frontage_m} m` : null].filter(Boolean).join(", ") || "—",
    lots: lotsText(p),
    FSR: p.fsr ?? "—",
  })),
);
for (const s of plan.skip) console.log(`Skipped ${s.address} (${s.da_number}): ${s.why}`);
console.log(`\n${plan.insert.length} to insert; ${plan.skip.length} skipped.`);

if (!values.apply) {
  console.log("Dry run: nothing written. Add --apply to insert.");
  process.exit(0);
}
if (!plan.insert.length) process.exit(0);
const { error } = await db.from("precedents").insert(plan.insert.map((p) => ({ ...p, org_id: values.org!, created_by: null })));
if (error) fail(`Insert failed, nothing written: ${error.message}`);
console.log(`Inserted ${plan.insert.length}.`);
