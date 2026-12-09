/**
 * One-off, STAGING ONLY: merges the same sale recorded more than once on a
 * site, with the rules research now uses (src/lib/research/dedupe.ts,
 * planFileMerges in comps.ts; owner approval 9 Dec 2026).
 *
 *   node scripts/merge-duplicate-sales.mts --env .env.test.local --project <staging ref> [--org <uuid>] [--apply]
 *
 * Without --apply it is a DRY RUN: it shows what it would merge and writes
 * nothing. Matching uses the official address from the NSW address register
 * (public, free) where found. A sale used in the price is always the one
 * kept and only gains links; rows merged into it are deleted. Two rows both
 * used in the price, or the same sale at different prices, are never merged
 * (they show as "possible duplicate" on the Sales tab). Deleted rows are
 * never used in the price, so no results change. Every write is audited by
 * the database trigger (user: none) and guarded by updated_at.
 *
 * Safety: refuses production, and unless --project matches the env file.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { planFileMerges, type ExistingSale } from "../src/lib/research/comps.ts";
import { cleanAddress } from "../src/lib/research/dedupe.ts";
import { searchText } from "../src/lib/planning/address.ts";
import { searchAddresses } from "../src/lib/planning/lookup.ts";

const JAC_PROJECTS_ORG_ID = "a1ac0000-0000-4000-8000-000000000001";
const PRODUCTION_REF = "mhewdwxjyokxlebrzgpi";
const COLUMNS = "id, site_id, address, address_key, sold_date, sold_date_precision, price, included, source, source_url, source_urls, seen_in, land_m2, gfa_m2, beds, baths, cars, new_build, description, adj_reason, updated_at";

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
if (!values.env || !values.project) fail("Usage: node scripts/merge-duplicate-sales.mts --env <file> --project <staging ref> [--org <uuid>] [--apply]");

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
if (ref === PRODUCTION_REF || values.project.trim().toLowerCase() === PRODUCTION_REF) fail("This clean-up is for staging only. Nothing was changed.");
if (ref !== values.project.trim().toLowerCase()) fail(`--project ${values.project} doesn't match ${values.env}, which points at ${ref}. Nothing was changed.`);

const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
const org = await db.from("organisations").select("id, name").eq("id", values.org).maybeSingle();
if (org.error || !org.data) fail(`Organisation ${values.org} not found in ${ref}.`);
console.log(`Project ${ref} · ${org.data.name} · ${values.apply ? "APPLY" : "DRY RUN (nothing is written)"}\n`);

const sites = await db.from("sites").select("id, name").eq("org_id", values.org).order("name");
if (sites.error) fail(sites.error.message);

/** The register's official address (null when not found). */
async function official(address: string): Promise<string | null> {
  try {
    const clean = cleanAddress(address);
    const matches = await searchAddresses(fetch, clean, 3, { attempts: 2, timeoutMs: 10_000 });
    const text = searchText(clean);
    return (matches.find((m) => m.address === text) ?? (matches.length === 1 ? matches[0] : null))?.address ?? null;
  } catch {
    return null;
  }
}

let merged = 0;
let removed = 0;
let changedMeanwhile = 0;
for (const site of sites.data ?? []) {
  const res = await db.from("sales_evidence").select(COLUMNS).eq("site_id", site.id);
  if (res.error) fail(res.error.message);
  const rows = (res.data ?? []) as unknown as (ExistingSale & { site_id: string })[];
  if (rows.length < 2) continue;
  const off = new Map<string, string | null>();
  await Promise.all(rows.filter((r) => !r.address_key).map(async (r) => off.set(r.id, await official(r.address))));
  const { merges, kept } = planFileMerges(rows, (e) => off.get(e.id) ?? null);
  if (!merges.length && !kept.length) continue;
  console.log(`— ${site.name} (${rows.length} sales)`);
  for (const m of merges) {
    const keep = rows.find((r) => r.id === m.keep.saleId)!;
    console.log(`  keep   ${keep.address} · ${keep.sold_date} · $${keep.price?.toLocaleString("en-AU")} · ${keep.source}${keep.included ? " · used in the price" : ""}`);
    for (const r of m.remove) {
      const row = rows.find((x) => x.id === r.id)!;
      console.log(`  merge  ${row.address} · ${row.sold_date} · $${row.price?.toLocaleString("en-AU")} · ${row.source} → removed`);
    }
    console.log(`  change ${Object.keys(m.keep.patch).length ? JSON.stringify(m.keep.patch) : "(none)"}`);
  }
  for (const k of kept) console.log(`  left   ${k.address}: ${k.why} (flagged "possible duplicate")`);
  if (!values.apply) continue;
  for (const m of merges) {
    if (Object.keys(m.keep.patch).length) {
      const u = await db.from("sales_evidence").update(m.keep.patch).eq("id", m.keep.saleId).eq("updated_at", m.keep.updatedAt).select("id");
      if (u.error) fail(u.error.message);
      if (!u.data?.length) {
        changedMeanwhile++;
        continue;
      }
    }
    for (const r of m.remove) {
      const row = rows.find((x) => x.id === r.id)!;
      const d = await db.from("sales_evidence").delete().eq("id", r.id).eq("updated_at", row.updated_at).eq("included", false).select("id");
      if (d.error) fail(d.error.message);
      removed += d.data?.length ?? 0;
    }
    merged++;
  }
}

if (!values.apply) {
  console.log("\nDry run: nothing was written. Re-run with --apply to merge.\n");
} else {
  console.log(`\nMerged ${merged} sale${merged === 1 ? "" : "s"}, removed ${removed} duplicate row${removed === 1 ? "" : "s"}${changedMeanwhile ? `; ${changedMeanwhile} changed meanwhile, skipped` : ""}.\n`);
}
