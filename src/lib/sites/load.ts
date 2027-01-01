/**
 * Loads everything the site screens need, with whichever client is passed:
 * the user's RLS client in the app (so RLS decides what they see), or a
 * secret-key client in the recalc:results script. No secrets are read here.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RulePack } from "../rules/types.ts";
import { withNewer } from "../rules/pack-checks.ts";
import { PACK_VERSION_COLUMNS, storedPacks, type PackVersionRow } from "../rules/versions.ts";
import {
  DOCUMENT_RUN_COLUMNS,
  PLANNING_RUN_COLUMNS,
  RESEARCH_RUN_COLUMNS,
  RESEARCH_TRY_COLUMNS,
  GOOD_RUN,
  SALE_COLUMNS,
  SCENARIO_COLUMNS,
  SITE_COLUMNS,
  QUOTE_COLUMNS,
  TERMS_COLUMNS,
  OFFER_COLUMNS,
  PACK_COLUMNS,
  HISTORY_COLUMNS,
  HISTORY_LIMIT,
  type PathwayHistoryRow,
  type OfferRow,
  type PackRow,
  type DocumentRunRow,
  type QuoteRow,
  type TermsRow,
  type PlanningRunRow,
  type ResearchRow,
  type ResearchRunRow,
  type ResearchTryRow,
  type SaleRow,
  type ScenarioRow,
  type SiteBundle,
  type SiteRow,
  type SiteShare,
} from "./types.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: string): boolean {
  return UUID.test(v);
}

export class LoadError extends Error {}

/** Each organisation's published rule packs in force today (D5b), and any built-in council pack put in doubt by a check (D5d). One that fails its checks is logged and left out. */
export async function loadRulePacks(db: SupabaseClient, orgIds: readonly string[]): Promise<Map<string, RulePack[]>> {
  const [r, orgs] = await Promise.all([db.from("current_rule_packs").select(PACK_VERSION_COLUMNS).in("org_id", orgIds).order("pack_id"), db.from("organisations").select("id, defaults").in("id", orgIds)]);
  if (r.error ?? orgs.error) throw new LoadError(`rule packs: ${(r.error ?? orgs.error)!.code}`);
  const rows = (r.data ?? []) as unknown as PackVersionRow[];
  return new Map(
    orgIds.map((id) => {
      const { packs, problems } = storedPacks(rows.filter((x) => x.org_id === id));
      for (const p of problems) console.error("rule pack:", p);
      // With any newer document "Check for updates" has found (D5d).
      return [id, withNewer(packs, orgs.data!.find((o) => o.id === id)?.defaults)];
    }),
  );
}

/**
 * The site and its active scenario (or its first, if none is marked active),
 * sales, latest finished research and the org defaults. Returns null when the
 * site doesn't exist or this client can't read it.
 */
export async function loadSiteBundle(
  db: SupabaseClient,
  siteId: string,
  opts: { includeResearch: boolean },
): Promise<SiteBundle | null> {
  if (!isUuid(siteId)) return null;
  const s = await db.from("sites").select(SITE_COLUMNS).eq("id", siteId).maybeSingle();
  if (s.error) throw new LoadError(`site: ${s.error.code}`);
  if (!s.data) return null;
  const site = s.data as unknown as SiteRow;

  const scenarioQuery = db.from("scenarios").select(SCENARIO_COLUMNS).eq("site_id", site.id);
  const [scen, sales, research, org, planning, goodRun, lastTry, documentRuns, quotes, terms, offer, packs, history, rulePacks, shares] = await Promise.all([
    site.active_scenario_id
      ? scenarioQuery.eq("id", site.active_scenario_id).maybeSingle()
      : scenarioQuery.order("created_at").limit(1).maybeSingle(),
    db.from("sales_evidence").select(SALE_COLUMNS).eq("site_id", site.id).order("sold_date", { ascending: false, nullsFirst: false }).order("address"),
    opts.includeResearch
      ? db
          .from("research_runs")
          .select("id, status, started_at, finished_at, step_claude")
          .eq("site_id", site.id)
          .in("status", ["ok", "partial"])
          .not("step_claude", "is", null)
          .neq("kind", "research")
          .order("finished_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    db.from("organisations").select("defaults").eq("id", site.org_id).maybeSingle(),
    // The latest finished planning lookup (5a), whatever its outcome.
    opts.includeResearch
      ? db
          .from("research_runs")
          .select(PLANNING_RUN_COLUMNS)
          .eq("site_id", site.id)
          .not("step_planning", "is", null)
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // The latest Claude research run (5c-2) with results, and the latest try: a failed re-run mustn't hide good research.
    opts.includeResearch
      ? db.from("research_runs").select(RESEARCH_RUN_COLUMNS).eq("site_id", site.id).eq("kind", "research").in("status", GOOD_RUN).order("started_at", { ascending: false }).order("id").limit(1).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    opts.includeResearch
      ? db.from("research_runs").select(RESEARCH_TRY_COLUMNS).eq("site_id", site.id).eq("kind", "research").order("started_at", { ascending: false }).order("id").limit(1).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // Document reads (C1).
    opts.includeResearch
      ? db.from("research_runs").select(DOCUMENT_RUN_COLUMNS).eq("site_id", site.id).eq("kind", "document").order("started_at", { ascending: false }).order("id")
      : Promise.resolve({ data: null, error: null }),
    // Quotes and term sheets (C2a): RLS gives Viewers none.
    db.from("quotes").select(QUOTE_COLUMNS).eq("site_id", site.id).order("created_at").order("id"),
    db.from("lender_terms").select(TERMS_COLUMNS).eq("site_id", site.id).order("created_at").order("id"),
    // The offer pack's settings and saved versions (C3): RLS gives Viewers none.
    db.from("site_offers").select(OFFER_COLUMNS).eq("site_id", site.id).maybeSingle(),
    db.from("reports").select(PACK_COLUMNS).eq("site_id", site.id).eq("kind", "offer_pack").order("version", { ascending: false }),
    // Why the recommended pathway changed (D3): RLS gives Viewers none.
    opts.includeResearch ? db.from("pathway_history").select(HISTORY_COLUMNS).eq("site_id", site.id).order("seq", { ascending: false }).limit(HISTORY_LIMIT) : Promise.resolve({ data: null, error: null }),
    loadRulePacks(db, [site.org_id]),
    db.from("site_shares").select("user_id, access").eq("site_id", site.id).order("created_at"),
  ]);
  for (const [what, r] of [["scenario", scen], ["shares", shares], ["sales", sales], ["research", research], ["organisation", org], ["planning", planning], ["research run", goodRun], ["research try", lastTry], ["document runs", documentRuns], ["quotes", quotes], ["lender terms", terms], ["offer", offer], ["offer packs", packs], ["pathway history", history]] as const) {
    if (r.error) throw new LoadError(`${what}: ${r.error.code}`);
  }
  let researchRun = (goodRun.data as unknown as ResearchRunRow | null) ?? null;
  const latest = (lastTry.data as unknown as ResearchTryRow | null) ?? null;
  if (!researchRun && latest) {
    // None has results: the latest, whole, to say what went wrong.
    const r = await db.from("research_runs").select(RESEARCH_RUN_COLUMNS).eq("id", latest.id).maybeSingle();
    if (r.error) throw new LoadError(`research run: ${r.error.code}`);
    researchRun = (r.data as unknown as ResearchRunRow | null) ?? null;
  }

  return {
    site,
    shares: (shares.data as unknown as SiteShare[] | null) ?? [],
    scenario: (scen.data as unknown as ScenarioRow | null) ?? null,
    sales: (sales.data as unknown as SaleRow[] | null) ?? [],
    research: (research.data as unknown as ResearchRow | null) ?? null,
    planning: (planning.data as unknown as PlanningRunRow | null) ?? null,
    ...(opts.includeResearch ? {} : { limited: true as const }),
    researchRun,
    researchTry: researchRun && latest && latest.id !== researchRun.id ? latest : null,
    documentRuns: (documentRuns.data as unknown as DocumentRunRow[] | null) ?? [],
    quotes: (quotes.data as unknown as QuoteRow[] | null) ?? [],
    lenderTerms: (terms.data as unknown as TermsRow[] | null) ?? [],
    offer: (offer.data as unknown as OfferRow | null) ?? null,
    packs: (packs.data as unknown as PackRow[] | null) ?? [],
    ...(opts.includeResearch ? { pathwayHistory: ((history.data as unknown as PathwayHistoryRow[] | null) ?? []).map((r, i) => (i ? { ...r, basis: null } : r)) } : {}),
    orgDefaults: ((org.data as { defaults?: unknown } | null)?.defaults ?? null) as SiteBundle["orgDefaults"],
    ...(rulePacks.get(site.org_id)?.length ? { rulePacks: rulePacks.get(site.org_id)! } : {}),
  };
}
