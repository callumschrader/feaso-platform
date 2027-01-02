/**
 * The `list` block saved with a scenario's results (Package A3), so the Sites
 * list never runs the engine or the pathway evaluator. Pure, tested.
 *
 *   list: { version, basis, toResolve, step, pathway, packId, pack, archived? }
 *
 * The count and the recommendation come from `siteGates`, as on the site's own
 * pages. Viewers can read results, so the block never holds a sale, a price or
 * a residual land value. `basis` hashes everything the block was worked out
 * from; the list compares it with today's rows to spot an old block.
 *
 * `archived` is what was open, and the figures, when the site was set to Not
 * proceeding: `sinceArchived` says what has changed since.
 */
import { leviesExpired, packExpired, sydneyDay } from "../rules/label.ts";
import type { RulePack } from "../rules/types.ts";
import { packsOf } from "../rules/versions.ts";
import { buildEngineRequest } from "./engine-request.ts";
import { money, pct } from "./format.ts";
import { appraisalStale, readAppraisal } from "./sale-price.ts";
import { siteGates, type SiteGates } from "./gates.ts";
import { isHeld } from "../pathways/held.ts";
import { coveringPackOf } from "./pathways.ts";
import { canonicalJson, evaluateSite, hash53, readStoredResults, requestHash, verdictFor, type Num, type StoredResults } from "./results.ts";
import { FULL_STEPS, stepCounts, type FullStep } from "./routes.ts";
import type { ResolveItem } from "./to-resolve.ts";
import type { SiteBundle } from "./types.ts";

/**
 * Bump when the To resolve or recommendation rules change. Nothing else is
 * needed: the list shows "—" for older blocks, and each site saves a fresh one
 * when it's next opened or saved (`recalc:results -- --list-only` is optional).
 */
export const LIST_VERSION = 13;

export type ArchivedSnapshot = {
  at: string;
  /** Hashed To resolve items: enough to tell which are new. */
  items: string[];
  recommended: { key: string; label: string } | null;
  verdict: string | null;
  marginOnCost: Num;
  maxOffer: Num;
};

export type ListBlock = {
  version: number;
  basis: string;
  toResolve: number;
  /** The first full feasibility step with something open, else Finance and review. */
  step: FullStep;
  /** The recommended pathway, adopted or not. */
  /** Nothing is recommended yet because what's worth the most isn't settled. */
  held?: true;
  pathway: { key: string; label: string; /** Others are within 2%: too close to call (D2). */ close?: true } | null;
  packId: string | null;
  pack: string | null;
  archived?: ArchivedSnapshot;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** results.list → the block, or null when it's missing or another version's. */
export function readListBlock(json: unknown): ListBlock | null {
  if (!isObj(json) || json.version !== LIST_VERSION) return null;
  if (typeof json.basis !== "string" || typeof json.toResolve !== "number" || !FULL_STEPS.includes(json.step as FullStep)) return null;
  return json as unknown as ListBlock;
}

/** The snapshot taken on archiving, whatever the block's version: a new version must not lose it. */
function readArchived(bundle: SiteBundle): ArchivedSnapshot | undefined {
  const list: unknown = readStoredResults(bundle.scenario?.results)?.list;
  const a = isObj(list) ? list.archived : undefined;
  return isObj(a) && typeof a.at === "string" && Array.isArray(a.items) ? (a as unknown as ArchivedSnapshot) : undefined;
}

type RunRef = { id: string; updated_at: string };
/** What the basis reads: a full bundle, or the list's lighter one (runs by id and version only). */
/** A quote or term sheet as the list needs it (C2a): its expiry changes To resolve without a save. */
export type MoneyRef = { id: string; updated_at: string; expires_on: string | null };
export type BasisBundle = Omit<SiteBundle, "planning" | "researchRun" | "documentRuns" | "quotes" | "lenderTerms"> & {
  planning?: RunRef | null;
  researchRun?: RunRef | null;
  documentRuns?: readonly RunRef[];
  quotes?: readonly MoneyRef[];
  lenderTerms?: readonly MoneyRef[];
  /** As the site's own (D5b). Pass it, or a published pack looks like no change. */
  rulePacks?: RulePack[];
};

/** Not read by the To resolve rules: changing them leaves the block current. */
const IGNORED = ["org_id", "created_by", "name", "status", "gate_waivers", "not_proceeding", "ignored_near_misses", "visibility", "active_scenario_id", "updated_at"];

/** The rule packs a block depends on: its council's and the state's; every pack when no council pack covers the site yet. */
function packsKey(packs: readonly RulePack[], packId: string | null, today: string): string[] {
  return packs.filter((p) => p.kind === "state" || packId === null || p.id === packId).map((p) => `${p.id}:${p.version}:${packExpired(p, today)}${leviesExpired(p) ? ":levies" : ""}`);
}

const staleAppraisal = (b: BasisBundle, today: string): boolean => {
  const a = readAppraisal(b.scenario?.appraisal);
  return !!a && appraisalStale(a, today);
};

export function listBasis(b: BasisBundle, packId: string | null, today: string): string {
  const site = Object.fromEntries(Object.entries(b.site).filter(([k]) => !IGNORED.includes(k)));
  const run = (r: RunRef | null | undefined) => (r ? [r.id, r.updated_at] : null);
  return hash53(
    canonicalJson({
      request: requestHash(buildEngineRequest(b as unknown as SiteBundle)),
      site,
      scenario: [b.scenario?.product ?? null, b.scenario?.dev_pathway ?? null, b.scenario?.sale_price ?? null, b.scenario?.appraisal ?? null],
      // Age alone changes To resolve (D2), so only once an appraisal has gone stale.
      ...(staleAppraisal(b, today) ? { appraisal: "stale" } : {}),
      sales: b.sales.map((s) => `${s.id}:${s.updated_at}`).sort(),
      planning: run(b.planning),
      research: run(b.researchRun),
      // Only once a document has been read, so every other site's block stays current.
      ...(b.documentRuns?.length ? { documents: b.documentRuns.map((r) => `${r.id}:${r.updated_at}`).sort() } : {}),
      // Only once a quote or term sheet exists (C2a), with whether each has expired today.
      ...(b.quotes?.length || b.lenderTerms?.length ? { money: [...(b.quotes ?? []), ...(b.lenderTerms ?? [])].map((r) => `${r.id}:${r.updated_at}:${!!r.expires_on && r.expires_on < today}`).sort() } : {}),
      packs: packsKey(packsOf(b), packId, today),
    }),
  );
}

export function listBlockCurrent(block: ListBlock | null, b: BasisBundle, today: string): boolean {
  return !!block && block.basis === listBasis(b, block.packId, today);
}

const itemKey = (i: ResolveItem) => hash53(`${i.id}|${i.status}`);

function recommendedOf(stage: SiteGates): ListBlock["pathway"] {
  const ev = stage.evaluation;
  if (ev?.state !== "evaluated" || !ev.recommended) return null;
  const o = ev.options.find((x) => x.key === ev.recommended);
  return o ? { key: o.key, label: o.label, ...(ev.close.length ? { close: true as const } : {}) } : null;
}

const figuresOf = (r: StoredResults, mode: string | undefined) => ({
  verdict: verdictFor(r.summary, mode ?? "quick"),
  marginOnCost: r.summary?.marginOnCost ?? null,
  maxOffer: r.summary?.residualLandValue ?? null,
});

/** The bundle must include the lookup and research runs (an editor's, or the secret key's). `results` is the site's current calculation. */
export function listBlock(bundle: SiteBundle, results: StoredResults, now: Date, opts: { archive?: boolean } = {}): ListBlock {
  const today = sydneyDay(now);
  const stage = siteGates(bundle, results, today);
  const pack = coveringPackOf(bundle);
  const counts = stepCounts(stage.resolve.items);
  const recommended = recommendedOf(stage);
  // Kept while the site stays archived; dropped when it's restored.
  const kept = bundle.site.status === "not_proceeding" ? readArchived(bundle) : undefined;
  const archived = opts.archive ? { at: now.toISOString(), items: stage.resolve.items.map(itemKey), recommended, ...figuresOf(results, bundle.scenario?.mode) } : kept;
  return {
    version: LIST_VERSION,
    basis: listBasis(bundle, pack?.id ?? null, today),
    toResolve: stage.resolve.count,
    step: FULL_STEPS.find((s) => counts[s] > 0) ?? "finance",
    pathway: recommended,
    ...(!recommended && stage.evaluation?.state === "evaluated" && stage.evaluation.options.some((o) => isHeld(o) && o.money) ? { held: true as const } : {}),
    packId: pack?.id ?? null,
    pack: pack?.name ?? null,
    ...(archived ? { archived } : {}),
  };
}

/** The site's results as they're stored: calculated now, with the list block. */
export function resultsToStore(bundle: SiteBundle, now: Date, opts: { archive?: boolean } = {}): StoredResults {
  const results = evaluateSite(bundle, now);
  return { ...results, list: listBlock(bundle, results, now, opts) };
}

export type SinceArchived = { items: Pick<ResolveItem, "id" | "short" | "status" | "href">[]; changes: string[] };

const VERDICT: Record<string, string> = { go: "Go", marginal: "Marginal", "no-go": "No-go" };

/** What has come up since the site was archived; null when nothing has, or there's no snapshot to compare with. */
export function sinceArchived(bundle: SiteBundle, results: StoredResults, stage: SiteGates): SinceArchived | null {
  const was = readArchived(bundle);
  if (!was) return null;
  const known = new Set(was.items);
  const items = stage.resolve.items.filter((i) => !known.has(itemKey(i))).map(({ id, short, status, href }) => ({ id, short, status, href }));
  const now = figuresOf(results, bundle.scenario?.mode);
  const word = (v: string | null) => (v ? (VERDICT[v] ?? v) : "none");
  const changes: string[] = [];
  const differs = (a: Num, b: Num, by: number) => (a === null || b === null ? a !== b : Math.abs(a - b) >= by);
  if (was.verdict !== now.verdict) changes.push(`Verdict: was ${word(was.verdict)}, now ${word(now.verdict)}`);
  if (differs(was.marginOnCost, now.marginOnCost, 0.0005)) changes.push(`Margin on cost: was ${pct(was.marginOnCost)}, now ${pct(now.marginOnCost)}`);
  if (differs(was.maxOffer, now.maxOffer, 1)) changes.push(`Max offer: was ${money(was.maxOffer)}, now ${money(now.maxOffer)}`);
  const rec = recommendedOf(stage);
  const close = stage.evaluation?.state === "evaluated" ? stage.evaluation.close : [];
  if ((was.recommended?.key ?? null) !== (rec?.key ?? null) && !close.includes(was.recommended?.key ?? "")) changes.push(`Recommended pathway: was ${was.recommended?.label ?? "none"}, now ${rec?.label ?? "none"}`);
  return items.length || changes.length ? { items, changes } : null;
}
