/**
 * "Results out of date" for the Sites list, and for people who can't see
 * everything the results were calculated from (Viewers can't read licensed
 * sales, so they can't rebuild the request hash themselves).
 *
 * resultsCurrent(userDb, privilegedDb, siteIds):
 *  1. asks the database, AS THE USER (their RLS client), which of the sites
 *     they can read; any other id is dropped and gets no answer at all;
 *  2. for those, rebuilds the engine request with the privileged client and
 *     compares its hash with the stored results';
 *  3. returns ONLY a boolean per readable site: true = current, false = out
 *     of date or nothing stored. No figures, inputs or sales leave this file.
 *
 * Nothing here runs the engine or the pathway evaluator: it compares hashes.
 * Sites are read in batches (A3), a few queries per batch rather than per site.
 *
 * The privileged (secret-key) client is created by staleness.server.ts,
 * which is server-only. This file reads no secrets.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sydneyDay } from "../rules/label.ts";
import { listBlockCurrent, readListBlock, type BasisBundle } from "./list-block.ts";
import { isUuid, loadRulePacks } from "./load.ts";
import { isCurrent, readStoredResults } from "./results.ts";
import { GOOD_RUN, SALE_COLUMNS, SITE_COLUMNS, type Json, type SaleRow, type ScenarioRow, type SiteBundle, type SiteRow } from "./types.ts";

/** Ids per query (they go in the URL). */
const BATCH = 50;
/** The API returns at most this many rows at once. */
const PAGE = 1000;

export const batches = <T>(all: readonly T[], size = BATCH): T[][] => Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));

type Page = { data: unknown; error: { code?: string } | null };

/** Every row of a query, a page at a time: a long list of sales is never cut short. */
async function allRows<T>(what: string, page: (from: number, to: number) => PromiseLike<Page>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const r = await page(from, from + PAGE - 1);
    if (r.error) throw new Error(`${what}: ${r.error.code}`);
    const rows = (r.data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

const groupBy = <T extends { site_id: string }>(rows: readonly T[]) => {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(r.site_id, [...(out.get(r.site_id) ?? []), r]);
  return out;
};

type Run = { id: string; site_id: string; updated_at: string };
type Money = Run & { expires_on: string | null };
type Saved = { schema: unknown; status: unknown; requestHash: unknown; engineVersion: unknown; list: unknown };

export type Currency = { results: boolean; list: boolean };

/** Whether each site's results, and its list block, match what they'd be worked out from now. Pass only ids the user can read. */
export async function currencyOf(db: SupabaseClient, readableIds: readonly string[], now: Date = new Date()): Promise<Map<string, Currency>> {
  const out = new Map<string, Currency>();
  const today = sydneyDay(now);
  await Promise.all(
    batches([...new Set(readableIds.filter(isUuid))]).map(async (ids) => {
      const [sites, scenarios, sales, lookups, research, documents, quotes, terms] = await Promise.all([
        allRows<SiteRow>("sites", (a, b) => db.from("sites").select(SITE_COLUMNS).in("id", ids).order("id").range(a, b)),
        allRows<ScenarioRow & Saved>("scenarios", (a, b) =>
          db
            .from("scenarios")
            .select(
              "id, site_id, name, dev_type, dev_pathway, mode, product, inputs, sale_price, appraisal, updated_at, schema:results->schema, status:results->status, requestHash:results->requestHash, engineVersion:results->engineVersion, list:results->list",
            )
            .in("site_id", ids)
            .order("created_at")
            .order("id")
            .range(a, b),
        ),
        // The same order as loadSiteBundle: the request hash depends on it.
        allRows<SaleRow & { site_id: string }>("sales", (a, b) =>
          db.from("sales_evidence").select(`site_id, ${SALE_COLUMNS}`).in("site_id", ids).order("sold_date", { ascending: false, nullsFirst: false }).order("address").order("id").range(a, b),
        ),
        allRows<Run>("lookups", (a, b) =>
          db.from("research_runs").select("id, site_id, updated_at").in("site_id", ids).not("step_planning", "is", null).order("started_at", { ascending: false }).order("id").range(a, b),
        ),
        allRows<Run & { status: string }>("research", (a, b) => db.from("research_runs").select("id, site_id, status, updated_at").in("site_id", ids).eq("kind", "research").order("started_at", { ascending: false }).order("id").range(a, b)),
        allRows<Run>("documents", (a, b) => db.from("research_runs").select("id, site_id, updated_at").in("site_id", ids).eq("kind", "document").order("id").range(a, b)),
        allRows<Money>("quotes", (a, b) => db.from("quotes").select("id, site_id, updated_at, expires_on").in("site_id", ids).order("id").range(a, b)),
        allRows<Money>("lender terms", (a, b) => db.from("lender_terms").select("id, site_id, updated_at, expires_on").in("site_id", ids).order("id").range(a, b)),
      ]);
      const orgIds = [...new Set(sites.map((s) => s.org_id))];
      const [orgs, rulePacks] = await Promise.all([db.from("organisations").select("id, defaults").in("id", orgIds), loadRulePacks(db, orgIds)]);
      if (orgs.error) throw new Error(`organisations: ${orgs.error.code}`);
      const defaults = new Map(((orgs.data ?? []) as { id: string; defaults: Json }[]).map((o) => [o.id, o.defaults]));
      const [scenariosOf, salesOf, lookupsOf, researchOf, documentsOf, quotesOf, termsOf] = [groupBy(scenarios), groupBy(sales), groupBy(lookups), groupBy(research), groupBy(documents), groupBy(quotes), groupBy(terms)];
      for (const site of sites) {
        const mine = scenariosOf.get(site.id) ?? [];
        const scenario = (site.active_scenario_id ? mine.find((s) => s.id === site.active_scenario_id) : mine[0]) ?? null;
        const bundle: BasisBundle = {
          site,
          scenario,
          sales: salesOf.get(site.id) ?? [],
          research: null,
          orgDefaults: defaults.get(site.org_id) ?? null,
          planning: lookupsOf.get(site.id)?.[0] ?? null,
          // As loadSiteBundle: the latest with results, else the latest.
          researchRun: researchOf.get(site.id)?.find((r) => GOOD_RUN.includes(r.status)) ?? researchOf.get(site.id)?.[0] ?? null,
          documentRuns: documentsOf.get(site.id) ?? [],
          quotes: quotesOf.get(site.id) ?? [],
          lenderTerms: termsOf.get(site.id) ?? [],
          rulePacks: rulePacks.get(site.org_id),
        };
        const stored = scenario && readStoredResults({ schema: scenario.schema, status: scenario.status, requestHash: scenario.requestHash, engineVersion: scenario.engineVersion });
        out.set(site.id, { results: isCurrent(stored, bundle as unknown as SiteBundle), list: listBlockCurrent(readListBlock(scenario?.list), bundle, today) });
      }
    }),
  );
  return out;
}

export async function resultsCurrent(userDb: SupabaseClient, privilegedDb: SupabaseClient, siteIds: readonly string[]): Promise<Map<string, boolean>> {
  const ids = [...new Set(siteIds.filter(isUuid))];
  const allowed: string[] = [];
  for (const batch of batches(ids)) {
    const readable = await userDb.from("sites").select("id").in("id", batch);
    if (readable.error) throw new Error(`readable sites: ${readable.error.code}`);
    allowed.push(...((readable.data ?? []) as { id: string }[]).map((r) => r.id).filter((id) => batch.includes(id)));
  }
  return new Map([...(await currencyOf(privilegedDb, allowed))].map(([id, c]) => [id, c.results]));
}
