/**
 * Comparable sales found by research (Phase 5c-2): the de-duplication key,
 * distance from the site and context flags, and the rows to add. Pure, tested.
 *
 * - Key: normalised address + sale month (research-brief §3). Unit numbers
 *   stay in the key, so the two halves of a duplex are different sales.
 * - A sale already on the site with the same key wins; the research value is
 *   offered as a difference only if its price or date differs.
 * - New rows arrive unconfirmed and not used in the price ("Use in price"
 *   OFF), licensed (owner decision 5c Q2), with the suggested adjustment.
 * - Flags (context only, never a filter): more than 1.5 km away, sold more
 *   than 24 months ago, address not found on the NSW address register.
 */
import { STREET_TYPES } from "../planning/address.ts";
import type { ResearchSale } from "./validate.ts";

export const NEAR_M = 1500;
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

export type ExistingSale = { id: string; address: string; sold_date: string | null; price: number | null; updated_at: string };

export type SalePlan = {
  insert: (ResearchSale & { addressKey: string; distanceM: number | null })[];
  /** Research sales matching one already on the site whose price or date differs. */
  differs: { saleId: string; address: string; current: { price: number | null; sold_date: string | null }; found: ResearchSale }[];
  /** Same key, same values, or a repeat within this run: not added. */
  skipped: { address: string; why: "on file" | "repeat" }[];
};

/**
 * Splits the research sales into new rows, differences with sales already on
 * the site, and repeats. `located` gives each sale's distance from the site
 * (null when the address wasn't found).
 */
export function planSales(found: ResearchSale[], existing: ExistingSale[], located: (s: ResearchSale) => number | null): SalePlan {
  const plan: SalePlan = { insert: [], differs: [], skipped: [] };
  const onFile = new Map(existing.map((e) => [`${addressKey(e.address)}|${saleMonth(e.sold_date)}`, e]));
  const seen = new Set<string>();
  for (const s of found) {
    const key = addressKey(s.address);
    const k = `${key}|${saleMonth(s.soldDate)}`;
    if (seen.has(k)) {
      plan.skipped.push({ address: s.address, why: "repeat" });
      continue;
    }
    seen.add(k);
    const e = onFile.get(k);
    if (e) {
      const sameDate = !e.sold_date || s.precision === "month" || e.sold_date === s.soldDate;
      if (e.price === s.price && sameDate) plan.skipped.push({ address: s.address, why: "on file" });
      else plan.differs.push({ saleId: e.id, address: e.address, current: { price: e.price, sold_date: e.sold_date }, found: s });
      continue;
    }
    plan.insert.push({ ...s, addressKey: key, distanceM: located(s) });
  }
  return plan;
}

/** The sales_evidence row for a new research sale. */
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
    adjustment_pct: s.adjustmentPct,
    adj_reason: s.adjReason || null,
    distance_m: s.distanceM,
    seen_in: s.seenIn,
    source: "claude",
    source_url: s.url,
    licensed: true,
    accepted: false,
    included: false,
  };
}
