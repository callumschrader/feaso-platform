/**
 * Package D5b: works out every site of a STAGING project, read only, and
 * writes one JSON file of what its pages show, so two versions of the code
 * can be compared site by site.
 *
 *   node scripts/check-pack-versions.mts <repo root> <env file> <staging ref> <now ISO> <out.json> [--stored]
 *
 * <repo root>: the code to run (this checkout, or a worktree of the old one).
 * --stored: also gives each site a published copy of every built-in council
 * pack, in memory, which must change nothing.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";

const [root, envFile, ref, nowIso, out, flag] = process.argv.slice(2);
const lib = (f: string) => import(pathToFileURL(resolve(root, "src/lib", f)).href);
const env = parseEnv(readFileSync(envFile, "utf8"));
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!url.includes(`//${ref}.`) || ref !== env.SUPABASE_STAGING_PROJECT_REF || ref === env.SUPABASE_PRODUCTION_PROJECT_REF) throw new Error("Staging only.");
const db = createClient(url, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const now = new Date(nowIso);

const [{ loadSiteBundle }, { sydneyDay }, results, { buildEngineRequest }, { siteGates }, pathways, { listBlock }, { currencyOf }, view, { PACKS }] = await Promise.all(
  ["sites/load.ts", "rules/label.ts", "sites/results.ts", "sites/engine-request.ts", "sites/gates.ts", "sites/pathways.ts", "sites/list-block.ts", "sites/staleness.ts", "sites/planning-view.ts", "rules/packs.ts"].map(lib),
);
const today = sydneyDay(now);
const { data, error } = await db.from("sites").select("id").order("id");
if (error) throw new Error(error.code);
const ids = (data as { id: string }[]).map((s) => s.id);
const currency = await currencyOf(db, ids, now);
const sites: Record<string, unknown> = {};
await Promise.all(
  Array.from({ length: 4 }, async (_, lane) => {
    for (let i = lane; i < ids.length; i += 4) {
      const loaded = await loadSiteBundle(db, ids[i], { includeResearch: true });
      const b = flag === "--stored" ? { ...loaded, rulePacks: structuredClone(PACKS.filter((p: { kind: string }) => p.kind === "council")) } : loaded;
      const r = results.evaluateSite(b, now);
      sites[ids[i]] = {
        hash: b.scenario ? results.requestHash(buildEngineRequest(b)) : null,
        results: r,
        pathway: pathways.pathwayEvaluation(b, today),
        inputs: pathways.pathwayInputs(b),
        permissibility: pathways.permissibilityOf(b, today),
        offers: pathways.packOffers(b, today),
        noMinimum: pathways.packNoMinimum(b, today),
        measures: pathways.openMeasures(b),
        checks: pathways.councilChecks(b),
        levyDrift: pathways.levyDrift(b),
        gates: siteGates(b, r, today),
        list: b.scenario ? listBlock(b, r, now) : null,
        fsr: view.fsrOptions(b, today),
        currency: currency.get(ids[i]),
      };
    }
  }),
);
writeFileSync(out, JSON.stringify(Object.fromEntries(Object.entries(sites).sort()), null, 1));
console.log(`${ids.length} sites, ${Object.values(sites).filter((s) => (s as { pathway: { state?: string } | null }).pathway?.state === "evaluated").length} with a pathway comparison.`);
