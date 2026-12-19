/**
 * Comparable sales found by research (Phase 5c-2): the de-duplication key,
 * distance from the site and context flags, and the rows to add. Pure, tested.
 *
 * - Matching (dedupe.ts): the official address from the NSW address register
 *   where found, then same price or dates within 60 days. Unit numbers and
 *   letters stay in the key, so the two halves of a duplex are different.
 *   Repeats within a run are merged, keeping every link.
 * - A sale already on the site wins: links are added to it (and its empty
 *   fields filled, unless it's used in the price); a different price is
 *   offered as a difference.
 * - New rows arrive unconfirmed and not used in the price ("Use in price"
 *   OFF), licensed (owner decision 5c Q2), with the suggested adjustment.
 * - Flags (context only, never a filter): more than 1.5 km away, sold more
 *   than 24 months ago, address not found on the NSW address register.
 */
import { STREET_TYPES } from "../planning/address.ts";
import { completeness, groupSame, mergeRecords, propertyKey, relation } from "./dedupe.ts";
import { LINK_MISMATCH } from "./link-match.ts";
import type { ResearchSale } from "./validate.ts";

export const NEAR_M = 1500;

/** What a distance is measured from (sales_evidence.distance_basis): the sale's own address, its parent lot (37B measured at 37), or its lot (Lot/DP). */
export const DISTANCE_BASES = ["address", "parent_lot", "lot"] as const;
export type DistanceBasis = (typeof DISTANCE_BASES)[number];
export const RECENT_MONTHS = 24;

/** "Unit 2/10 Smith St., Earlwood NSW 2206" → "2/10 SMITH STREET EARLWOOD". */
export function addressKey(address: string): string {
  let s = address.toUpperCase().replace(/[’']/g, "");
  s = s.replace(/\b(UNIT|U|APT|APARTMENT|VILLA|TOWNHOUSE|TH)\s*(\d+[A-Z]?)\s*[/,]?\s*(?=\d)/g, "$2/");
  s = s.replace(/\s*\/\s*/g, "/");
  s = s.replace(/[,.]/g, " ").replace(/\bNEW SOUTH WALES\b|\bNSW\b/g, " ").replace(/\b\d{4}\s*$/, " ");
  const tokens = s.split(/\s+/).filter(Boolean);
  let named = 0;
  return tokens
    .map((t, i) => {
      if (i > 0 && named > 0 && STREET_TYPES[t]) {
        named = -1000;
        return STREET_TYPES[t];
      }
      if (!/^\d/.test(t)) named++;
      return t;
    })
    .join(" ")
    .slice(0, 300);
}

export const saleMonth = (date: string | null) => (date ? date.slice(0, 7) : "");

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function monthsBetween(soldDate: string, today: string): number {
  const [y1, m1] = soldDate.split("-").map(Number);
  const [y2, m2] = today.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

export type CompFlag = "far" | "old" | "not-found";
export const FLAG_TEXT: Record<CompFlag, string> = {
  far: "More than 1.5 km from the site",
  old: "Sold more than 24 months ago",
  "not-found": "Address not found on the NSW address register",
};

/** Context flags for a research sale already stored. */
export function compFlags(s: { source: string; distance_m: number | null; sold_date: string | null }, today: string, siteLocated: boolean): CompFlag[] {
  const out: CompFlag[] = [];
  if (s.distance_m !== null && s.distance_m > NEAR_M) out.push("far");
  if (s.sold_date && monthsBetween(s.sold_date, today) > RECENT_MONTHS) out.push("old");
  if (s.source === "claude" && s.distance_m === null && siteLocated) out.push("not-found");
  return out;
}

/** A sale already on the site (the columns matching needs). */
export type ExistingSale = {
  id: string;
  address: string;
  address_key?: string | null;
  sold_date: string | null;
  sold_date_precision?: string | null;
  price: number | null;
  included?: boolean;
  source?: string | null;
  source_url?: string | null;
  source_urls?: string[] | null;
  seen_in?: string | null;
  land_m2?: number | null;
  gfa_m2?: number | null;
  beds?: number | null;
  baths?: number | null;
  cars?: number | null;
  new_build?: boolean | null;
  description?: string | null;
  adj_reason?: string | null;
  updated_at: string;
};

/** Fields a merge may fill on a row that isn't used in the price (empty ones only). */
export const FILL_FIELDS = ["land_m2", "gfa_m2", "beds", "baths", "cars", "new_build", "description", "adj_reason"] as const;
export const MAX_LINKS = 20;

export type SaleUpdate = { saleId: string; updatedAt: string; address: string; patch: Record<string, unknown> };

export type SalePlan = {
  insert: (ResearchSale & { addressKey: string; distanceM: number | null; distanceBasis: DistanceBasis | null; urls: string[] })[];
  /** Research sales matching one already on the site at a different price (offered for Accept or Reject). */
  differs: { saleId: string; address: string; current: { price: number | null; sold_date: string | null }; found: ResearchSale }[];
  /** Links (and, for a row not used in the price, empty fields) added to sales on file. */
  update: SaleUpdate[];
  /** Merged into another sale of this run, or already on file: not added. */
  skipped: { address: string; why: "on file" | "repeat" }[];
};

/** Links of a row on file. */
export const rowLinks = (e: Pick<ExistingSale, "source_url" | "source_urls">) => [e.source_url ?? "", ...(e.source_urls ?? [])].filter(Boolean);

const rowView = (e: ExistingSale, official: (e: ExistingSale) => string | null) => ({
  key: e.address_key || propertyKey(e.address, official(e)),
  date: e.sold_date,
  precision: (e.sold_date_precision === "month" ? "month" : "day") as "day" | "month",
  price: e.price,
});

const rowRank = (e: ExistingSale) => ({ ...e, seenIn: e.source === "claude" ? e.seen_in : "opened", precision: e.sold_date_precision ?? "day" });

/** The patch that adds `links` (and fills empty fields, when the row isn't used in the price) to a row on file. */
function enrich(e: ExistingSale, links: string[], fill: Partial<Record<(typeof FILL_FIELDS)[number], unknown>>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const have = new Set(rowLinks(e));
  const extra = links.filter((u) => u && !have.has(u));
  if (extra.length) {
    const main = e.source_url ? [] : extra.splice(0, 1);
    if (main.length) patch.source_url = main[0];
    if (extra.length) patch.source_urls = [...(e.source_urls ?? []), ...extra].slice(0, MAX_LINKS);
  }
  // Owner rule: a row used in the price is kept and its values never change.
  if (!e.included) for (const f of FILL_FIELDS) if ((e[f] === null || e[f] === undefined || e[f] === "") && fill[f] !== null && fill[f] !== undefined && fill[f] !== "") patch[f] = fill[f];
  return patch;
}

/**
 * Splits the research sales into new rows, links and gaps to add to sales on
 * file, differences, and repeats (dedupe.ts rules). `located` gives a sale's
 * distance from the site; `official` the register's address for a research
 * sale or a row on file (null when not found).
 */
export function planSales(
  found: ResearchSale[],
  existing: ExistingSale[],
  located: (s: ResearchSale) => number | null,
  official: { sale?: (s: ResearchSale) => string | null; row?: (e: ExistingSale) => string | null; basis?: (s: ResearchSale) => DistanceBasis | null } = {},
): SalePlan {
  const plan: SalePlan = { insert: [], differs: [], update: [], skipped: [] };
  const offSale = official.sale ?? (() => null);
  const offRow = official.row ?? (() => null);
  const view = (s: ResearchSale) => ({ key: propertyKey(s.address, offSale(s)), date: s.soldDate, precision: s.precision, price: s.price });
  const rows = existing.map((e) => ({ e, v: rowView(e, offRow) }));
  const updates = new Map<string, SaleUpdate>();

  for (const group of groupSame(found, view)) {
    const { merged, kept, urls } = mergeRecords(group as (ResearchSale & Record<string, unknown>)[], (s) => (s.url ? [s.url] : []));
    // A repeat's good link stands in for one that was dropped.
    const m = { ...(merged as ResearchSale), url: urls[0] ?? null, linkDropped: !urls.length && group.some((s) => s.linkDropped) };
    // The callers look sales up by the objects they passed in: ask about the
    // kept original, never the merged copy (same address, date and price).
    const orig = kept as ResearchSale;
    for (const s of group) if (s !== kept) plan.skipped.push({ address: s.address, why: "repeat" });
    const mv = view(orig);
    const matches = rows.filter((r) => relation(mv, r.v) === "same").map((r) => r.e);
    if (matches.length) {
      // Prefer a row used in the price, then the most complete.
      const e = [...matches].sort((a, b) => Number(!!b.included) - Number(!!a.included) || completeness(rowRank(b), FILL_FIELDS) - completeness(rowRank(a), FILL_FIELDS))[0];
      const base = updates.get(e.id);
      const cur = base ? { ...e, ...base.patch } as ExistingSale : e;
      const patch = enrich(cur, urls, { land_m2: m.land, gfa_m2: m.gfa, beds: m.beds, baths: m.baths, cars: m.cars, new_build: m.newBuild, description: saleDescription(m), adj_reason: m.adjReason || null });
      if (Object.keys(patch).length) updates.set(e.id, { saleId: e.id, updatedAt: e.updated_at, address: e.address, patch: { ...(base?.patch ?? {}), ...patch } });
      if (e.price !== null && e.price !== m.price) plan.differs.push({ saleId: e.id, address: e.address, current: { price: e.price, sold_date: e.sold_date }, found: m });
      else plan.skipped.push({ address: m.address, why: "on file" });
      continue;
    }
    const d = located(orig);
    plan.insert.push({ ...m, addressKey: mv.key, distanceM: d, distanceBasis: d === null ? null : (official.basis?.(orig) ?? "address"), urls: urls.filter((u) => u !== m.url) });
  }
  plan.update = [...updates.values()];
  return plan;
}

export type FileMerge = {
  /** The row kept, and its patch (links from the others; gaps filled when not used in the price). */
  keep: SaleUpdate;
  /** Rows merged into it, to delete. */
  remove: { id: string; address: string }[];
};

/**
 * Merges the same sale recorded more than once on a site (the staging
 * clean-up; dedupe.ts rules). A row used in the price is always kept and
 * never changed but for links; two rows both used in the price, or the same
 * sale at different prices, are never merged (they stay, flagged "possible
 * duplicate", for a person to decide).
 */
export function planFileMerges(rows: ExistingSale[], official: (e: ExistingSale) => string | null = () => null): { merges: FileMerge[]; kept: { address: string; why: string }[] } {
  const kept: { address: string; why: string }[] = [];
  const merges: FileMerge[] = [];
  for (const group of groupSame(rows, (e) => rowView(e, official))) {
    if (group.length < 2) continue;
    const used = group.filter((e) => e.included);
    if (used.length > 1) {
      kept.push({ address: group.map((e) => e.address).join(" / "), why: "more than one is used in the price" });
      continue;
    }
    const prices = new Set(group.map((e) => e.price).filter((p) => p !== null));
    if (prices.size > 1) {
      kept.push({ address: group.map((e) => e.address).join(" / "), why: "different prices" });
      continue;
    }
    const ranked = used.length ? [used[0], ...group.filter((e) => e !== used[0])] : [...group].sort((a, b) => completeness(rowRank(b), FILL_FIELDS) - completeness(rowRank(a), FILL_FIELDS));
    const [keep, ...rest] = ranked;
    let cur: ExistingSale = keep;
    for (const r of rest) cur = { ...cur, ...enrich(cur, rowLinks(r), r) };
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(cur)) if ((keep as Record<string, unknown>)[k] !== v) patch[k] = v;
    merges.push({ keep: { saleId: keep.id, updatedAt: keep.updated_at, address: keep.address, patch }, remove: rest.map((r) => ({ id: r.id, address: r.address })) });
  }
  return { merges, kept };
}

const PRODUCT_LABEL: Record<string, string> = { "duplex half": "Duplex half", "semi-detached": "Semi-detached", townhouse: "Townhouse", terrace: "Terrace", villa: "Villa" };

/** The stored description: product, title and build year where shown, then Claude's words (at most 280 characters). */
export function saleDescription(s: Pick<ResearchSale, "product" | "title" | "buildYear" | "description">): string | null {
  const facts = [s.product ? PRODUCT_LABEL[s.product] : null, s.title ? `${s.title} title` : null, s.buildYear ? `built ${s.buildYear}` : null].filter(Boolean).join(", ");
  const text = [facts ? `${facts}.` : "", s.description].filter(Boolean).join(" ");
  return text ? text.slice(0, 280) : null;
}

export function saleRow(s: SalePlan["insert"][number], ids: { orgId: string; siteId: string; runId: string }) {
  return {
    org_id: ids.orgId,
    site_id: ids.siteId,
    run_id: ids.runId,
    address: s.address,
    address_key: s.addressKey,
    sold_date: s.soldDate,
    sold_date_precision: s.precision,
    price: s.price,
    land_m2: s.land,
    gfa_m2: s.gfa,
    beds: s.beds,
    baths: s.baths,
    cars: s.cars,
    new_build: s.newBuild,
    description: saleDescription(s),
    source_urls: s.urls.slice(0, MAX_LINKS),
    adjustment_pct: s.adjustmentPct,
    adj_reason: s.adjReason || null,
    distance_m: s.distanceM,
    distance_basis: s.distanceM === null ? null : s.distanceBasis,
    seen_in: s.seenIn,
    source: "claude",
    source_url: s.url,
    ...(s.linkDropped ? { field_sources: { source_url: { source: LINK_MISMATCH } } } : {}),
    licensed: true,
    accepted: false,
    included: false,
  };
}
